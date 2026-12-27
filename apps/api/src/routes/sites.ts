import { zValidator } from "@hono/zod-validator";
import {
  AddSiteItemInput,
  AddSiteNoteInput,
  CreateSiteInput,
  SetRoomProgressInput,
  SetSiteItemStatusInput,
  SetSiteLocationInput,
  UpdateSiteInput,
  siteProgressTotals,
  type SiteProgress,
  type SiteRow,
  type Stage,
} from "@sparkytalk/shared";
import { and, desc, eq, inArray, isNull, max } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/client";
import { employees, levels, roomProgress, rooms, siteItems, siteNotes, sites } from "../db/schema";
import { isManager, requireManager, type AppEnv } from "../lib/auth";
import { idParam } from "../lib/http";
import { UnknownStructureError, createSite, loadSites, updateStructure } from "../lib/sites";

async function ownSite(id: string, companyId: string) {
  const [site] = await db
    .select({ id: sites.id })
    .from(sites)
    .where(and(eq(sites.id, id), eq(sites.companyId, companyId)));
  return site;
}

export const siteRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const { companyId } = c.get("user");
    const [list, cells] = await Promise.all([
      loadSites(db, companyId),
      db
        .select({ roomId: roomProgress.roomId, stage: roomProgress.stage })
        .from(roomProgress)
        .innerJoin(rooms, eq(rooms.id, roomProgress.roomId))
        .innerJoin(levels, eq(levels.id, rooms.levelId))
        .innerJoin(sites, eq(sites.id, levels.siteId))
        .where(and(eq(sites.companyId, companyId), eq(roomProgress.status, "done"))),
    ]);
    const stages = new Map<string, Stage[]>();
    for (const c of cells) stages.set(c.roomId, [...(stages.get(c.roomId) ?? []), c.stage]);
    const rows: SiteRow[] = list.map((s) => {
      const done = s.levels.flatMap((l) =>
        l.rooms.flatMap((r) => (stages.get(r.id) ?? []).map((stage) => ({ roomId: r.id, stage }))),
      );
      return { ...s, progress: siteProgressTotals(s, done) };
    });
    return c.json(rows);
  })
  .post("/", requireManager, zValidator("json", CreateSiteInput), async (c) => {
    const input = c.req.valid("json");
    const site = await db.transaction((tx) => createSite(tx, c.get("user").companyId, input));
    return c.json(site, 201);
  })
  .patch("/:id", requireManager, idParam, zValidator("json", UpdateSiteInput), async (c) => {
    const { levels: structure, ...fields } = c.req.valid("json");
    const site = await ownSite(c.req.valid("param").id, c.get("user").companyId);
    if (!site) return c.json({ error: "not_found" }, 404);
    try {
      await db.transaction(async (tx) => {
        if (Object.values(fields).some((v) => v !== undefined)) {
          await tx.update(sites).set(fields).where(eq(sites.id, site.id));
        }
        if (structure) await updateStructure(tx, site.id, structure);
      });
    } catch (err) {
      if (err instanceof UnknownStructureError) return c.json({ error: "unknown_room_or_level" }, 422);
      throw err;
    }
    return c.json({ ok: true });
  })
  /**
   * Set or correct a site's location. Workers may call this too, for the
   * "我在这个工地" on-site capture when the address isn't on the map yet —
   * but only owners/admins can overwrite a location that is already set.
   */
  .put("/:id/location", zValidator("json", SetSiteLocationInput), async (c) => {
    const input = c.req.valid("json");
    const user = c.get("user");
    const conditions = [eq(sites.id, c.req.param("id")), eq(sites.companyId, user.companyId)];
    if (!isManager(user)) conditions.push(isNull(sites.location));
    const geofence = input.geofence ?? { kind: "circle" as const, center: input.location, radiusM: 60 };
    const [row] = await db
      .update(sites)
      .set({ location: input.location, geofence, locationSource: input.source })
      .where(and(...conditions))
      .returning();
    if (!row) return c.json({ error: "not_found_or_already_located" }, 404);
    return c.json(row);
  })
  /** Room × stage progress and recent notes for one site. */
  .get("/:id/progress", async (c) => {
    const user = c.get("user");
    const [site] = await db
      .select({ id: sites.id })
      .from(sites)
      .where(and(eq(sites.id, c.req.param("id")), eq(sites.companyId, user.companyId)));
    if (!site) return c.json({ error: "not_found" }, 404);
    const roomIds = db
      .select({ id: rooms.id })
      .from(rooms)
      .innerJoin(levels, eq(rooms.levelId, levels.id))
      .where(eq(levels.siteId, site.id));
    const [cells, notes] = await Promise.all([
      db
        .select({
          roomId: roomProgress.roomId,
          stage: roomProgress.stage,
          status: roomProgress.status,
          remainingDays: roomProgress.remainingDays,
        })
        .from(roomProgress)
        .where(inArray(roomProgress.roomId, roomIds)),
      db
        .select({
          id: siteNotes.id,
          note: siteNotes.note,
          createdByName: employees.name,
          createdAt: siteNotes.createdAt,
        })
        .from(siteNotes)
        .innerJoin(employees, eq(siteNotes.createdBy, employees.id))
        .where(eq(siteNotes.siteId, site.id))
        .orderBy(desc(siteNotes.createdAt))
        .limit(20),
    ]);
    const progress: SiteProgress = {
      rooms: cells,
      notes: notes.map((n) => ({ ...n, createdAt: n.createdAt.toISOString() })),
    };
    return c.json(progress);
  })
  /** Tick off progress by hand; workers may do this too. */
  .put("/:id/progress", idParam, zValidator("json", SetRoomProgressInput), async (c) => {
    const user = c.get("user");
    const { updates } = c.req.valid("json");
    const site = await ownSite(c.req.valid("param").id, user.companyId);
    if (!site) return c.json({ error: "not_found" }, 404);
    const roomIds = [...new Set(updates.map((u) => u.roomId))];
    const found = await db
      .select({ id: rooms.id })
      .from(rooms)
      .innerJoin(levels, eq(rooms.levelId, levels.id))
      .where(and(eq(levels.siteId, site.id), inArray(rooms.id, roomIds)));
    if (found.length !== roomIds.length) return c.json({ error: "unknown_room_or_level" }, 422);
    await db.transaction(async (tx) => {
      for (const u of updates) {
        const values = {
          status: u.status,
          remainingDays: u.status === "in_progress" ? u.remainingDays : null,
          updatedBy: user.id,
          updatedAt: new Date(),
        };
        await tx
          .insert(roomProgress)
          .values({ roomId: u.roomId, stage: u.stage, ...values })
          .onConflictDoUpdate({ target: [roomProgress.roomId, roomProgress.stage], set: values });
      }
    });
    return c.json({ ok: true });
  })
  .post("/:id/notes", idParam, zValidator("json", AddSiteNoteInput), async (c) => {
    const user = c.get("user");
    const site = await ownSite(c.req.valid("param").id, user.companyId);
    if (!site) return c.json({ error: "not_found" }, 404);
    const { id, note } = c.req.valid("json");
    await db.insert(siteNotes).values({
      id,
      companyId: user.companyId,
      siteId: site.id,
      note,
      createdBy: user.id,
    }).onConflictDoNothing();
    return c.json({ ok: true }, 201);
  })
  .patch(
    "/:id/items/:itemId",
    zValidator("param", z.object({ id: z.string().uuid(), itemId: z.string().uuid() })),
    zValidator("json", SetSiteItemStatusInput),
    async (c) => {
      const user = c.get("user");
      const { id, itemId } = c.req.valid("param");
      const { status, remainingDays } = c.req.valid("json");
      const site = await ownSite(id, user.companyId);
      if (!site) return c.json({ error: "not_found" }, 404);
      const updated = await db
        .update(siteItems)
        .set({
          status,
          remainingDays: status === "in_progress" ? remainingDays : null,
          updatedBy: user.id,
          updatedAt: new Date(),
        })
        .where(and(eq(siteItems.id, itemId), eq(siteItems.siteId, site.id)))
        .returning({ id: siteItems.id });
      if (!updated.length) return c.json({ error: "not_found" }, 404);
      return c.json({ ok: true });
    },
  )
  .post("/:id/items", requireManager, zValidator("json", AddSiteItemInput), async (c) => {
    const user = c.get("user");
    const input = c.req.valid("json");
    const [site] = await db
      .select({ id: sites.id })
      .from(sites)
      .where(and(eq(sites.id, c.req.param("id")), eq(sites.companyId, user.companyId)));
    if (!site) return c.json({ error: "not_found" }, 404);
    const [last] = await db
      .select({ n: max(siteItems.sortOrder) })
      .from(siteItems)
      .where(eq(siteItems.siteId, site.id));
    const [item] = await db
      .insert(siteItems)
      .values({ siteId: site.id, ...input, sortOrder: (last?.n ?? -1) + 1 })
      .returning();
    return c.json(item, 201);
  })
  .delete("/:id/items/:itemId", requireManager, async (c) => {
    const user = c.get("user");
    const owned = db
      .select({ id: sites.id })
      .from(sites)
      .where(and(eq(sites.id, c.req.param("id")), eq(sites.companyId, user.companyId)));
    const rows = await db
      .delete(siteItems)
      .where(and(eq(siteItems.id, c.req.param("itemId")), inArray(siteItems.siteId, owned)))
      .returning({ id: siteItems.id });
    if (!rows.length) return c.json({ error: "not_found" }, 404);
    return c.json({ ok: true });
  });

import { zValidator } from "@hono/zod-validator";
import { CreateCountTasksInput, FinishCountInput, countResult, expectedAt, type CountTask } from "@sparkytalk/shared";
import { and, asc, desc, eq, gte, inArray, isNull, or } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Hono } from "hono";
import { db } from "../db/client";
import { countTasks, employees, materials, sites, stockChanges, stockPlaces } from "../db/schema";
import { isManager, requireManager, type AppEnv } from "../lib/auth";
import { idParam } from "../lib/http";
import { loadInventory } from "../lib/inventory";
import { materialQuantities, saveMaterialRecord } from "../lib/materials";
import { pastTime } from "../lib/progress";

const DONE_DAYS = 30;

/** The owner asks people to count a van, the warehouse or a site; the count updates the stock there. */
export const countTaskRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const user = c.get("user");
    const doneBy = alias(employees, "done_by_employee");
    const recently = new Date(Date.now() - DONE_DAYS * 86_400_000);
    const open = isNull(countTasks.doneAt);
    const rows = await db
      .select({ task: countTasks, place: stockPlaces.name, site: sites.displayName, assignee: employees.name, doneByName: doneBy.name })
      .from(countTasks)
      .innerJoin(employees, eq(employees.id, countTasks.assigneeId))
      .leftJoin(stockPlaces, eq(stockPlaces.id, countTasks.placeId))
      .leftJoin(sites, eq(sites.id, countTasks.siteId))
      .leftJoin(doneBy, eq(doneBy.id, countTasks.doneBy))
      .where(
        and(
          eq(countTasks.companyId, user.companyId),
          isNull(countTasks.cancelledAt),
          isManager(user) ? or(open, gte(countTasks.doneAt, recently)) : and(open, eq(countTasks.assigneeId, user.id)),
        ),
      )
      .orderBy(asc(countTasks.due), desc(countTasks.createdAt));
    const inventory = rows.some((r) => !r.task.doneAt) ? await loadInventory(user.companyId) : null;
    return c.json(
      rows.map(
        ({ task: t, place, site, assignee, doneByName }): CountTask => ({
          id: t.id,
          placeId: t.placeId,
          siteId: t.siteId,
          where: place ?? site ?? "",
          assigneeId: t.assigneeId,
          assigneeName: assignee,
          due: t.due,
          note: t.note,
          createdAt: t.createdAt.toISOString(),
          doneAt: t.doneAt?.toISOString() ?? null,
          doneByName,
          known: t.doneAt || !inventory ? [] : expectedAt(t, inventory).map(({ quantity: _, ...m }) => m),
          result: t.result,
        }),
      ),
    );
  })
  .post("/", requireManager, zValidator("json", CreateCountTasksInput), async (c) => {
    const { id: createdBy, companyId } = c.get("user");
    const { targets, due, note } = c.req.valid("json");
    const ids = (pick: (t: (typeof targets)[number]) => string | null) => [...new Set(targets.flatMap((t) => pick(t) ?? []))];
    const [people, places, siteIds] = [ids((t) => t.assigneeId), ids((t) => t.placeId), ids((t) => t.siteId)];
    const [okPeople, okPlaces, okSites] = await Promise.all([
      db.$count(employees, and(eq(employees.companyId, companyId), eq(employees.active, true), inArray(employees.id, people))),
      db.$count(stockPlaces, and(eq(stockPlaces.companyId, companyId), eq(stockPlaces.active, true), inArray(stockPlaces.id, places))),
      db.$count(sites, and(eq(sites.companyId, companyId), eq(sites.archived, false), inArray(sites.id, siteIds))),
    ]);
    if (okPeople !== people.length) return c.json({ error: "unknown_employee" }, 422);
    if (okPlaces !== places.length) return c.json({ error: "unknown_place" }, 422);
    if (okSites !== siteIds.length) return c.json({ error: "unknown_site" }, 422);
    await db.insert(countTasks).values(targets.map((t) => ({ ...t, companyId, createdBy, due, note: note || null })));
    return c.json({ ok: true }, 201);
  })
  .delete("/:id", requireManager, idParam, async (c) => {
    await db
      .update(countTasks)
      .set({ cancelledAt: new Date() })
      .where(and(eq(countTasks.id, c.req.valid("param").id), eq(countTasks.companyId, c.get("user").companyId), isNull(countTasks.doneAt)));
    return c.json({ ok: true });
  })
  /**
   * The count itself. Sending it again does nothing. A count that was made without signal before the
   * task was cancelled is still a count, so it is kept.
   */
  .post("/:id/done", idParam, zValidator("json", FinishCountInput), async (c) => {
    const user = c.get("user");
    const { lines, at: when } = c.req.valid("json");
    const mine = and(eq(countTasks.id, c.req.valid("param").id), eq(countTasks.companyId, user.companyId));
    const [task] = await db.select().from(countTasks).where(mine);
    if (!task) return c.json({ error: "not_found" }, 404);
    if (task.assigneeId !== user.id && !isManager(user)) return c.json({ error: "forbidden" }, 403);
    const at = pastTime(when);
    const expected = expectedAt(task, await loadInventory(user.companyId, at));
    await db.transaction(async (tx) => {
      const [first] = await tx
        .update(countTasks)
        .set({ doneAt: at, doneBy: user.id })
        .where(and(mine, isNull(countTasks.doneAt)))
        .returning({ id: countTasks.id });
      if (!first) return;
      if (!lines.length) {
        await tx.update(countTasks).set({ result: [] }).where(mine);
        return;
      }
      const quantities = await materialQuantities(tx, user.companyId, lines);
      const names = await tx.select().from(materials).where(inArray(materials.id, [...quantities.keys()]));
      const counted = names.map((m) => ({ materialId: m.id, name: m.name, unit: m.unit, quantity: quantities.get(m.id)! }));
      await tx.update(countTasks).set({ result: countResult(counted, expected) }).where(mine);
      if (task.siteId) {
        await saveMaterialRecord(tx, user.companyId, task.siteId, user.id, { move: "left_on_site", at: when, lines: counted }, at);
      } else if (task.placeId) {
        const { placeId } = task;
        await tx.insert(stockChanges).values(
          counted.map(({ materialId, quantity }) => ({ companyId: user.companyId, placeId, materialId, employeeId: user.id, kind: "count" as const, quantity, at })),
        );
      }
      await tx.update(materials).set({ active: true }).where(inArray(materials.id, [...quantities.keys()]));
    });
    return c.json({ ok: true }, 201);
  });

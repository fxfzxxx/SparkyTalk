import { zValidator } from "@hono/zod-validator";
import { CreateVanInput, RecordStockInput, UpdateStockPlaceInput, materialInventory } from "@sparkytalk/shared";
import { and, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { db } from "../db/client";
import { employees, materials, stockChanges, stockPlaces } from "../db/schema";
import { requireManager, type AppEnv } from "../lib/auth";
import { idParam } from "../lib/http";
import { loadInventory, loadPlaces, loadStockEvents } from "../lib/inventory";
import { materialFields, materialQuantities } from "../lib/materials";

/** What the company has in the warehouse and the vans (rules in packages/shared/src/inventory.ts). */
export const inventoryRoutes = new Hono<AppEnv>()
  .use(requireManager)
  .get("/", async (c) => c.json(await loadInventory(c.get("user").companyId)))
  .get("/:id", idParam, async (c) => {
    const { companyId } = c.get("user");
    const { id } = c.req.valid("param");
    const [material] = await db
      .select(materialFields)
      .from(materials)
      .where(and(eq(materials.id, id), eq(materials.companyId, companyId)));
    if (!material) return c.json({ error: "not_found" }, 404);
    const [places, events] = await Promise.all([loadPlaces(companyId), loadStockEvents(companyId, { materialId: id })]);
    return c.json(materialInventory(material, places, events));
  })
  /** A delivery, a move between places or a count, of one or more materials. */
  .post("/", zValidator("json", RecordStockInput), async (c) => {
    const { id: employeeId, companyId } = c.get("user");
    const { kind, placeId, fromPlaceId, note, lines } = c.req.valid("json");
    const places = await loadPlaces(companyId);
    for (const wanted of [placeId, fromPlaceId]) {
      if (wanted && !places.some((p) => p.id === wanted && p.active)) return c.json({ error: "unknown_place" }, 422);
    }
    await db.transaction(async (tx) => {
      const quantities = await materialQuantities(tx, companyId, lines);
      await tx.insert(stockChanges).values(
        [...quantities].map(([materialId, quantity]) => ({
          companyId,
          materialId,
          placeId,
          fromPlaceId,
          employeeId,
          kind,
          quantity,
          note: note || null,
        })),
      );
      // Buying or counting something again means it is in use.
      await tx.update(materials).set({ active: true }).where(inArray(materials.id, [...quantities.keys()]));
    });
    return c.json({ ok: true }, 201);
  })
  .delete("/changes/:id", idParam, async (c) => {
    const { companyId } = c.get("user");
    await db
      .delete(stockChanges)
      .where(and(eq(stockChanges.id, c.req.valid("param").id), eq(stockChanges.companyId, companyId)));
    return c.json({ ok: true });
  });

const isStaff = async (companyId: string, id: string) =>
  (
    await db
      .select({ id: employees.id })
      .from(employees)
      .where(and(eq(employees.id, id), eq(employees.companyId, companyId), eq(employees.active, true)))
  ).length > 0;

/** The warehouse and the vans. Everyone sees them: phones ask where materials came from. */
export const stockPlaceRoutes = new Hono<AppEnv>()
  .get("/", async (c) => c.json(await loadPlaces(c.get("user").companyId)))
  .post("/", requireManager, zValidator("json", CreateVanInput), async (c) => {
    const { companyId } = c.get("user");
    const { name, employeeId } = c.req.valid("json");
    if (employeeId && !(await isStaff(companyId, employeeId))) return c.json({ error: "unknown_employee" }, 422);
    const [row] = await db.insert(stockPlaces).values({ companyId, name, employeeId, kind: "van" }).returning({ id: stockPlaces.id });
    return c.json(row!, 201);
  })
  .patch("/:id", requireManager, idParam, zValidator("json", UpdateStockPlaceInput), async (c) => {
    const { companyId } = c.get("user");
    const change = c.req.valid("json");
    const mine = and(eq(stockPlaces.id, c.req.valid("param").id), eq(stockPlaces.companyId, companyId));
    const [place] = await db.select().from(stockPlaces).where(mine);
    if (!place) return c.json({ error: "not_found" }, 404);
    // Someone's materials always need a place to come from.
    if (place.kind === "warehouse" && (change.active === false || change.employeeId)) return c.json({ error: "warehouse_stays" }, 422);
    if (change.employeeId && !(await isStaff(companyId, change.employeeId))) return c.json({ error: "unknown_employee" }, 422);
    if (Object.values(change).some((v) => v !== undefined)) await db.update(stockPlaces).set(change).where(mine);
    return c.json({ ok: true });
  });

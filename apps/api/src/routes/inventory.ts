import { zValidator } from "@hono/zod-validator";
import { RecordStockInput, stockHistory, stockMove, type StockEvent } from "@sparkytalk/shared";
import { and, asc, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { db } from "../db/client";
import { employees, materialLines, materialRecords, materials, sites, stockChanges } from "../db/schema";
import { requireManager, type AppEnv } from "../lib/auth";
import { idParam } from "../lib/http";
import { loadMaterialRecords, materialFields, materialQuantities } from "../lib/materials";

/** Everything that changes the stock, per material; for the whole company or one material. */
async function loadStockEvents(companyId: string, materialId?: string): Promise<Map<string, StockEvent[]>> {
  const [changes, moves] = await Promise.all([
    db
      .select({
        materialId: stockChanges.materialId,
        id: stockChanges.id,
        kind: stockChanges.kind,
        at: stockChanges.at,
        quantity: stockChanges.quantity,
        employeeName: employees.name,
        note: stockChanges.note,
      })
      .from(stockChanges)
      .innerJoin(employees, eq(employees.id, stockChanges.employeeId))
      .where(and(eq(stockChanges.companyId, companyId), materialId ? eq(stockChanges.materialId, materialId) : undefined)),
    db
      .select({
        materialId: materialLines.materialId,
        id: materialRecords.id,
        move: materialRecords.move,
        fromStock: materialRecords.fromStock,
        at: materialRecords.at,
        quantity: materialLines.quantity,
        employeeName: employees.name,
        siteId: sites.id,
        siteName: sites.displayName,
      })
      .from(materialRecords)
      .innerJoin(employees, eq(employees.id, materialRecords.employeeId))
      .innerJoin(sites, eq(sites.id, materialRecords.siteId))
      .innerJoin(materialLines, eq(materialLines.recordId, materialRecords.id))
      .where(and(eq(materialRecords.companyId, companyId), materialId ? eq(materialLines.materialId, materialId) : undefined)),
  ]);
  const events = new Map<string, StockEvent[]>();
  const add = (key: string, event: StockEvent) => void events.set(key, [...(events.get(key) ?? []), event]);
  for (const { materialId: key, at, ...c } of changes) add(key, { ...c, at: at.toISOString(), site: null });
  for (const m of moves) {
    const kind = stockMove(m);
    if (!kind || !m.quantity) continue;
    const { id, at, quantity, employeeName } = m;
    add(m.materialId, { id, kind, at: at.toISOString(), quantity, employeeName, site: { id: m.siteId, name: m.siteName }, note: null });
  }
  return events;
}

/** What the company has in store (rules in packages/shared/src/inventory.ts). */
export const inventoryRoutes = new Hono<AppEnv>()
  .use(requireManager)
  .get("/", async (c) => {
    const { companyId } = c.get("user");
    const [list, events] = await Promise.all([
      db
        .select(materialFields)
        .from(materials)
        .where(eq(materials.companyId, companyId))
        .orderBy(asc(materials.sortOrder), asc(materials.createdAt)),
      loadStockEvents(companyId),
    ]);
    return c.json(list.map((m) => ({ ...m, quantity: stockHistory(events.get(m.id) ?? []).quantity })));
  })
  .get("/:id", idParam, async (c) => {
    const { companyId } = c.get("user");
    const { id } = c.req.valid("param");
    const [material] = await db
      .select(materialFields)
      .from(materials)
      .where(and(eq(materials.id, id), eq(materials.companyId, companyId)));
    if (!material) return c.json({ error: "not_found" }, 404);
    const [events, records] = await Promise.all([
      loadStockEvents(companyId, id),
      loadMaterialRecords(db, companyId, { materialId: id }),
    ]);
    return c.json({ ...material, ...stockHistory(events.get(id) ?? []), records });
  })
  /** A delivery or a count of one or more materials. */
  .post("/", zValidator("json", RecordStockInput), async (c) => {
    const { id: employeeId, companyId } = c.get("user");
    const { kind, note, lines } = c.req.valid("json");
    await db.transaction(async (tx) => {
      const quantities = await materialQuantities(tx, companyId, lines);
      await tx
        .insert(stockChanges)
        .values([...quantities].map(([materialId, quantity]) => ({ companyId, materialId, employeeId, kind, quantity, note: note || null })));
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

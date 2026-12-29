import { buildInventory, stockMove, type StockEvent, type StockPlace } from "@sparkytalk/shared";
import { and, asc, eq, lte } from "drizzle-orm";
import { db } from "../db/client";
import { employees, materialLines, materialRecords, materials, sites, stockChanges, stockPlaces } from "../db/schema";
import { loadMaterialRecords, materialFields } from "./materials";

/** The warehouse first, then the vans. */
export const loadPlaces = (companyId: string): Promise<StockPlace[]> =>
  db
    .select({
      id: stockPlaces.id,
      name: stockPlaces.name,
      kind: stockPlaces.kind,
      employeeId: stockPlaces.employeeId,
      employeeName: employees.name,
      active: stockPlaces.active,
    })
    .from(stockPlaces)
    .leftJoin(employees, eq(employees.id, stockPlaces.employeeId))
    .where(eq(stockPlaces.companyId, companyId))
    .orderBy(asc(stockPlaces.kind), asc(stockPlaces.createdAt));

/** Everything that changed the stock; of one material, or up to a moment. */
export async function loadStockEvents(
  companyId: string,
  { materialId, until }: { materialId?: string; until?: Date } = {},
): Promise<StockEvent[]> {
  const [changes, moves] = await Promise.all([
    db
      .select({
        id: stockChanges.id,
        materialId: stockChanges.materialId,
        placeId: stockChanges.placeId,
        fromPlaceId: stockChanges.fromPlaceId,
        kind: stockChanges.kind,
        at: stockChanges.at,
        quantity: stockChanges.quantity,
        employeeName: employees.name,
        note: stockChanges.note,
      })
      .from(stockChanges)
      .innerJoin(employees, eq(employees.id, stockChanges.employeeId))
      .where(
        and(
          eq(stockChanges.companyId, companyId),
          materialId ? eq(stockChanges.materialId, materialId) : undefined,
          until ? lte(stockChanges.at, until) : undefined,
        ),
      ),
    db
      .select({
        id: materialRecords.id,
        materialId: materialLines.materialId,
        placeId: materialRecords.placeId,
        move: materialRecords.move,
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
      .where(
        and(
          eq(materialRecords.companyId, companyId),
          materialId ? eq(materialLines.materialId, materialId) : undefined,
          until ? lte(materialRecords.at, until) : undefined,
        ),
      ),
  ]);
  return [
    ...changes.flatMap(({ fromPlaceId, at, ...c }): StockEvent[] => {
      const event = { ...c, at: at.toISOString(), site: null, otherPlaceId: fromPlaceId };
      if (!fromPlaceId) return [event];
      return [
        { ...event, kind: "moved_in" },
        { ...event, kind: "moved_out", placeId: fromPlaceId, otherPlaceId: c.placeId },
      ];
    }),
    ...moves.flatMap(({ siteId, siteName, move, at, placeId, ...m }): StockEvent[] => {
      const kind = stockMove({ move, placeId });
      if (!kind || !placeId || !m.quantity) return [];
      return [{ ...m, kind, placeId, at: at.toISOString(), site: { id: siteId, name: siteName }, otherPlaceId: null, note: null }];
    }),
  ];
}

export async function loadInventory(companyId: string, until?: Date) {
  const [list, places, events, records, siteList] = await Promise.all([
    db
      .select(materialFields)
      .from(materials)
      .where(eq(materials.companyId, companyId))
      .orderBy(asc(materials.sortOrder), asc(materials.createdAt)),
    loadPlaces(companyId),
    loadStockEvents(companyId, { until }),
    loadMaterialRecords(db, companyId),
    db.select({ id: sites.id, name: sites.displayName }).from(sites).where(eq(sites.companyId, companyId)).orderBy(asc(sites.displayName)),
  ]);
  return buildInventory({
    materials: list,
    places,
    events,
    records: until ? records.filter((r) => Date.parse(r.at) <= until.getTime()) : records,
    sites: siteList,
  });
}

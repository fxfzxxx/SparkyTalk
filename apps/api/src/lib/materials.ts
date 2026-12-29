import { DEFAULT_MATERIALS, defaultPlace, type MaterialRecord, type RecordMaterialsInput } from "@sparkytalk/shared";
import { and, asc, desc, eq, lt, max, sql } from "drizzle-orm";
import type { Db, Tx } from "../db/client";
import { employees, materialLines, materialRecords, materials, stockPlaces } from "../db/schema";

/** What a new company starts with: the usual materials and a warehouse. */
export async function addDefaultMaterials(tx: Db | Tx, companyId: string) {
  await tx.insert(materials).values(DEFAULT_MATERIALS.map((m, sortOrder) => ({ companyId, ...m, sortOrder })));
  await tx.insert(stockPlaces).values({ companyId, name: "仓库", kind: "warehouse" });
}

export const materialFields = {
  id: materials.id,
  name: materials.name,
  unit: materials.unit,
  active: materials.active,
  minQuantity: materials.minQuantity,
};

/** Adds to the end of the company's list; the caller handles a name that is already on it. */
export async function addMaterial(tx: Db | Tx, companyId: string, name: string, unit: string) {
  const [last] = await tx.select({ n: max(materials.sortOrder) }).from(materials).where(eq(materials.companyId, companyId));
  const [row] = await tx
    .insert(materials)
    .values({ companyId, name, unit, sortOrder: (last?.n ?? -1) + 1 })
    .returning(materialFields);
  return row!;
}

/** The place that was picked, or that person's own when it is unknown. */
async function placeFor(tx: Tx, companyId: string, employeeId: string, wanted: string | null | undefined) {
  const places = await tx.select().from(stockPlaces).where(eq(stockPlaces.companyId, companyId)).orderBy(asc(stockPlaces.createdAt));
  return (places.find((p) => p.id === wanted) ?? defaultPlace(places, employeeId))?.id ?? null;
}

/** The company's records, newest first; for one site, or all sites up to a moment. */
export async function loadMaterialRecords(
  tx: Db | Tx,
  companyId: string,
  { siteId, before, materialId }: { siteId?: string; before?: Date; materialId?: string } = {},
): Promise<MaterialRecord[]> {
  const rows = await tx
    .select({
      id: materialRecords.id,
      siteId: materialRecords.siteId,
      employeeId: materialRecords.employeeId,
      employeeName: employees.name,
      move: materialRecords.move,
      at: materialRecords.at,
      placeId: materialRecords.placeId,
      name: materials.name,
      unit: materials.unit,
      quantity: materialLines.quantity,
    })
    .from(materialRecords)
    .innerJoin(employees, eq(employees.id, materialRecords.employeeId))
    .innerJoin(materialLines, eq(materialLines.recordId, materialRecords.id))
    .innerJoin(materials, eq(materials.id, materialLines.materialId))
    .where(
      and(
        eq(materialRecords.companyId, companyId),
        siteId ? eq(materialRecords.siteId, siteId) : undefined,
        materialId ? eq(materialLines.materialId, materialId) : undefined,
        before ? lt(materialRecords.at, before) : undefined,
      ),
    )
    .orderBy(desc(materialRecords.at), materialRecords.id, materials.sortOrder);
  const records = new Map<string, MaterialRecord>();
  for (const { name, unit, quantity, at, ...r } of rows) {
    const record = records.get(r.id) ?? { ...r, at: at.toISOString(), lines: [] };
    record.lines.push({ name, unit, quantity });
    records.set(r.id, record);
  }
  return [...records.values()];
}

/** Saves a record; the same id again does nothing. Materials that aren't on the list are added to it. */
export async function saveMaterialRecord(
  tx: Tx,
  companyId: string,
  siteId: string,
  employeeId: string,
  { id, move, placeId: wanted, lines }: RecordMaterialsInput,
  at: Date,
) {
  const placeId = move === "left_on_site" || (move === "brought" && wanted === null) ? null : await placeFor(tx, companyId, employeeId, wanted);
  const [record] = await tx
    .insert(materialRecords)
    .values({ id, companyId, siteId, employeeId, move, placeId, at })
    .onConflictDoNothing()
    .returning({ id: materialRecords.id });
  if (!record) return;
  const quantities = await materialQuantities(tx, companyId, lines);
  await tx
    .insert(materialLines)
    .values([...quantities].map(([materialId, quantity]) => ({ recordId: record.id, materialId, quantity })));
}

/** Quantity per material id. Materials that aren't on the company's list are added to it. */
export async function materialQuantities(tx: Tx, companyId: string, lines: RecordMaterialsInput["lines"]) {
  // One at a time per company, so two phones can't add the same new material at once.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${companyId}))`);
  const known = await tx.select().from(materials).where(eq(materials.companyId, companyId));
  const quantities = new Map<string, number>();
  for (const { materialId, name, unit, quantity } of lines) {
    let material: { id: string } | undefined =
      known.find((m) => m.id === materialId) ??
      known.find((m) => m.name.toLowerCase() === name.toLowerCase() && m.unit === unit);
    if (!material) {
      material = await addMaterial(tx, companyId, name, unit);
      known.push(...(await tx.select().from(materials).where(eq(materials.id, material.id))));
    }
    quantities.set(material.id, (quantities.get(material.id) ?? 0) + quantity);
  }
  return quantities;
}

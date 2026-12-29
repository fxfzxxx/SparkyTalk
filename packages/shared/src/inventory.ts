import { z } from "zod";
import type { LocalDate } from "./dates";
import { CreateMaterialInput, materialStock, type Material, type MaterialRecord } from "./materials";

/**
 * What the company has, and where: in the warehouse and in every van. Only deliveries, moves and
 * counts are typed in; what goes to a site and comes back follows from the site's material records.
 * For each place: stock = last count + deliveries and moves − taken to sites + brought back.
 * What lies on a site is not stock; it comes from the site's records (materials.ts).
 */
export const StockPlaceKind = z.enum(["warehouse", "van"]);
export type StockPlaceKind = z.infer<typeof StockPlaceKind>;

export interface StockPlace {
  id: string;
  name: string;
  kind: StockPlaceKind;
  /** Who drives the van. */
  employeeId: string | null;
  employeeName: string | null;
  active: boolean;
}

const PlaceName = z.string().trim().min(1).max(60);
export const CreateVanInput = z.object({ name: PlaceName, employeeId: z.string().uuid().nullable() });
export type CreateVanInput = z.infer<typeof CreateVanInput>;
export const UpdateStockPlaceInput = z.object({
  name: PlaceName.optional(),
  employeeId: z.string().uuid().nullable().optional(),
  active: z.boolean().optional(),
});
export type UpdateStockPlaceInput = z.infer<typeof UpdateStockPlaceInput>;

/** Where someone's materials come from and go back to unless they say otherwise: their van, or the warehouse. */
export function defaultPlace<T extends Pick<StockPlace, "kind" | "employeeId" | "active">>(places: T[], employeeId?: string): T | undefined {
  const active = places.filter((p) => p.active);
  return active.find((p) => p.kind === "van" && p.employeeId === employeeId) ?? active.find((p) => p.kind === "warehouse");
}

export const StockChangeKind = z.enum(["in", "count"]);
export type StockChangeKind = z.infer<typeof StockChangeKind>;

const Lines = z
  .array(
    CreateMaterialInput.extend({
      /** null = not on the list yet: found by name and unit, or added to it. */
      materialId: z.string().uuid().nullable(),
      quantity: z.number().min(0).max(1_000_000),
    }),
  )
  .max(200);

export const RecordStockInput = z
  .object({
    kind: StockChangeKind,
    placeId: z.string().uuid(),
    /** With "in": moved from another place instead of bought. */
    fromPlaceId: z.string().uuid().optional(),
    note: z.string().trim().max(200).optional(),
    lines: Lines.min(1),
  })
  .refine((i) => i.kind === "count" || i.lines.every((l) => l.quantity > 0), "a delivery needs a quantity")
  .refine((i) => !i.fromPlaceId || (i.kind === "in" && i.fromPlaceId !== i.placeId), "a move needs two places");
export type RecordStockInput = z.infer<typeof RecordStockInput>;

export interface StockEvent {
  id: string;
  materialId: string;
  placeId: string;
  /** out = taken to a site, back = brought back from one. */
  kind: StockChangeKind | "out" | "back" | "moved_in" | "moved_out";
  at: string;
  quantity: number;
  employeeName: string;
  site: { id: string; name: string } | null;
  /** The other place of a move. */
  otherPlaceId: string | null;
  note: string | null;
}

export interface StockEntry extends StockEvent {
  /** At this place afterwards; null before its first count or delivery. */
  after: number | null;
  /** How much the stock changed; for a count, how far it was off. Null when that isn't known. */
  change: number | null;
}

export interface InventoryItem extends Material {
  /** All places together; null = never counted or delivered anywhere, so nothing is known yet. */
  quantity: number | null;
  /** Places where the quantity is known. */
  places: { placeId: string; quantity: number }[];
}

export interface SiteStock {
  siteId: string;
  name: string;
  lastCount: string | null;
  lines: { name: string; unit: string; quantity: number; uncounted: boolean }[];
}

export interface Inventory {
  /** Including materials no longer in use. */
  items: InventoryItem[];
  places: (StockPlace & { lastCount: string | null })[];
  /** Sites with something left on them. */
  sites: SiteStock[];
}

export interface InventoryDetail extends InventoryItem {
  /** Newest first. */
  entries: StockEntry[];
}

const round = (n: number) => Math.round(n * 100) / 100;
const INCOMING: StockEvent["kind"][] = ["in", "back", "moved_in"];

/** Goes through one material's events at one place in time order. Entries are newest first. */
export function stockHistory(events: StockEvent[]): { quantity: number | null; entries: StockEntry[] } {
  let quantity: number | null = null;
  const entries = [...events]
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .map((e): StockEntry => {
      const before = quantity;
      const starts = e.kind === "in" || e.kind === "moved_in";
      if (e.kind === "count") quantity = e.quantity;
      // What went to and came from sites before stock was kept says nothing about what is there now.
      else if (before !== null || starts) quantity = round((before ?? 0) + (INCOMING.includes(e.kind) ? e.quantity : -e.quantity));
      const known = before !== null || starts;
      return { ...e, after: quantity, change: known && quantity !== null ? round(quantity - (before ?? 0)) : null };
    });
  return { quantity, entries: entries.reverse() };
}

function split<T>(items: T[], key: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return groups;
}

/** One material's stock per place, and everything that changed it. */
export function materialInventory(material: Material, places: StockPlace[], events: StockEvent[]): InventoryDetail {
  const perPlace = [...split(events.filter((e) => e.materialId === material.id), (e) => e.placeId)].map(([placeId, own]) => ({
    placeId,
    ...stockHistory(own),
  }));
  const known = places.flatMap((p) => {
    const quantity = p.active ? perPlace.find((x) => x.placeId === p.id)?.quantity : null;
    return quantity === null || quantity === undefined ? [] : [{ placeId: p.id, quantity }];
  });
  return {
    ...material,
    quantity: known.length ? round(known.reduce((sum, p) => sum + p.quantity, 0)) : null,
    places: known,
    entries: perPlace.flatMap((p) => p.entries).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)),
  };
}

export function buildInventory(input: {
  materials: Material[];
  places: StockPlace[];
  events: StockEvent[];
  records: MaterialRecord[];
  sites: { id: string; name: string }[];
}): Inventory {
  const { materials, places, events, records, sites } = input;
  const byMaterial = split(events, (e) => e.materialId);
  const latest = (times: string[]) => times.sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ?? null;
  const bySite = split(records, (r) => r.siteId);
  return {
    items: materials.map((m) => {
      const { entries: _, ...item } = materialInventory(m, places, byMaterial.get(m.id) ?? []);
      return item;
    }),
    places: places.map((p) => ({ ...p, lastCount: latest(events.filter((e) => e.placeId === p.id && e.kind === "count").map((e) => e.at)) })),
    sites: sites.flatMap(({ id, name }) => {
      const own = bySite.get(id) ?? [];
      const lines = materialStock(own)
        .stock.filter((s) => s.onSite > 0)
        .map((s) => ({ name: s.name, unit: s.unit, quantity: s.onSite, uncounted: s.uncountedSince !== null }));
      return lines.length ? [{ siteId: id, name, lastCount: latest(own.filter((r) => r.move !== "brought").map((r) => r.at)), lines }] : [];
    }),
  };
}

/** What a site record does to the stock; null when it does nothing. */
export function stockMove(r: Pick<MaterialRecord, "move" | "placeId">): "out" | "back" | null {
  if (!r.placeId || r.move === "left_on_site") return null;
  return r.move === "brought" ? "out" : "back";
}

/** "unset": there is some, but nobody said how much is enough. */
export type StockState = "off" | "restock" | "unknown" | "unset" | "ok";

export function stockState(m: InventoryItem): StockState {
  if (m.quantity === null) return "unknown";
  if (m.places.some((p) => p.quantity < 0)) return "off";
  if (m.quantity <= (m.minQuantity ?? 0)) return "restock";
  return m.minQuantity === null ? "unset" : "ok";
}

/** The owner asks someone to count what is in a van, the warehouse or on a site. */
const Target = z
  .object({ placeId: z.string().uuid().nullable(), siteId: z.string().uuid().nullable(), assigneeId: z.string().uuid() })
  .refine((t) => (t.placeId === null) !== (t.siteId === null), "a place or a site");
export const CreateCountTasksInput = z.object({
  targets: z.array(Target).min(1).max(50),
  due: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  note: z.string().trim().max(200).optional(),
});
export type CreateCountTasksInput = z.infer<typeof CreateCountTasksInput>;

/** No lines = there is nothing there. */
export const FinishCountInput = z.object({ at: z.string().datetime(), lines: Lines });
export type FinishCountInput = z.infer<typeof FinishCountInput>;

export interface CountTask {
  id: string;
  placeId: string | null;
  siteId: string | null;
  /** Name of the place or site. */
  where: string;
  assigneeId: string;
  assigneeName: string;
  due: LocalDate;
  note: string | null;
  createdAt: string;
  doneAt: string | null;
  doneByName: string | null;
  /** What should be there, without quantities: people should count, not copy. Empty once done. */
  known: { materialId: string; name: string; unit: string }[];
  /** What was counted and what the records said; for managers. */
  result: CountResult[] | null;
}
export interface CountResult {
  name: string;
  unit: string;
  counted: number;
  /** null = nothing was known about it there. */
  expected: number | null;
}

/** What should be at a task's place or site. */
export function expectedAt(target: Pick<CountTask, "placeId" | "siteId">, { items, sites }: Inventory) {
  if (target.placeId) {
    return items.flatMap((m) => {
      const here = m.places.find((p) => p.placeId === target.placeId);
      return here ? [{ materialId: m.id, name: m.name, unit: m.unit, quantity: here.quantity }] : [];
    });
  }
  const lines = sites.find((s) => s.siteId === target.siteId)?.lines ?? [];
  return lines.flatMap((l) => {
    const m = items.find((x) => x.name === l.name && x.unit === l.unit);
    return m ? [{ materialId: m.id, name: l.name, unit: l.unit, quantity: l.quantity }] : [];
  });
}

export function countResult(lines: { name: string; unit: string; quantity: number }[], expected: ReturnType<typeof expectedAt>): CountResult[] {
  const key = (m: { name: string; unit: string }) => `${m.name.toLowerCase()} ${m.unit}`;
  return lines.map((l) => ({
    name: l.name,
    unit: l.unit,
    counted: l.quantity,
    expected: expected.find((e) => key(e) === key(l))?.quantity ?? null,
  }));
}

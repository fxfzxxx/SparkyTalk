import { z } from "zod";
import { CreateMaterialInput, type Material, type MaterialRecord } from "./materials";

/**
 * What the company has in store. Only deliveries (in) and counts are typed in; what goes to a site
 * and comes back follows from the site's material records:
 * stock = last count + deliveries − taken to sites + brought back.
 */
export const StockChangeKind = z.enum(["in", "count"]);
export type StockChangeKind = z.infer<typeof StockChangeKind>;

export const RecordStockInput = z
  .object({
    kind: StockChangeKind,
    note: z.string().trim().max(200).optional(),
    lines: z
      .array(
        CreateMaterialInput.extend({
          /** null = not on the list yet: found by name and unit, or added to it. */
          materialId: z.string().uuid().nullable(),
          quantity: z.number().min(0).max(1_000_000),
        }),
      )
      .min(1)
      .max(100),
  })
  .refine((i) => i.kind === "count" || i.lines.every((l) => l.quantity > 0), "a delivery needs a quantity");
export type RecordStockInput = z.infer<typeof RecordStockInput>;

export interface StockEvent {
  id: string;
  /** out = taken to a site, back = brought back from one. */
  kind: StockChangeKind | "out" | "back";
  at: string;
  quantity: number;
  employeeName: string;
  site: { id: string; name: string } | null;
  note: string | null;
}

export interface StockEntry extends StockEvent {
  /** In store afterwards; null before the first count or delivery. */
  after: number | null;
  /** How much the stock changed; for a count, how far it was off. Null when that isn't known. */
  change: number | null;
}

export interface InventoryItem extends Material {
  /** null = never counted or delivered, so nothing is known yet. */
  quantity: number | null;
}

export interface InventoryDetail extends InventoryItem {
  entries: StockEntry[];
  /** The site records with this material, to show what still lies on sites. */
  records: MaterialRecord[];
}

const round = (n: number) => Math.round(n * 100) / 100;

/** Goes through one material's events in time order. Entries are newest first. */
export function stockHistory(events: StockEvent[]): { quantity: number | null; entries: StockEntry[] } {
  let quantity: number | null = null;
  const entries = [...events]
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .map((e): StockEntry => {
      const before = quantity;
      if (e.kind === "count") quantity = e.quantity;
      else if (e.kind === "in") quantity = round((before ?? 0) + e.quantity);
      // What moved before stock was kept says nothing about what is there now.
      else if (before !== null) quantity = round(before + (e.kind === "back" ? e.quantity : -e.quantity));
      const known = before !== null || e.kind === "in";
      return { ...e, after: quantity, change: known && quantity !== null ? round(quantity - (before ?? 0)) : null };
    });
  return { quantity, entries: entries.reverse() };
}

/** What a site record does to the stock; null when it does nothing. */
export function stockMove(r: Pick<MaterialRecord, "move" | "fromStock">): "out" | "back" | null {
  if (r.move === "brought") return r.fromStock ? "out" : null;
  return r.move === "taken_back" ? "back" : null;
}

/** "unset": there is some, but nobody said how much is enough. */
export type StockState = "off" | "restock" | "unknown" | "unset" | "ok";

export function stockState(m: InventoryItem): StockState {
  if (m.quantity === null) return "unknown";
  if (m.quantity < 0) return "off";
  if (m.quantity <= (m.minQuantity ?? 0)) return "restock";
  return m.minQuantity === null ? "unset" : "ok";
}

import { z } from "zod";

/**
 * Materials on a site. People record what they brought and, when they finish, what is left;
 * what was used follows from the two and is never typed in.
 */
export const MaterialMove = z.enum([
  "brought",
  /** Counted at the end and left on the site for next time. */
  "left_on_site",
  /** Counted at the end and taken away again. */
  "taken_back",
]);
export type MaterialMove = z.infer<typeof MaterialMove>;

export const MATERIAL_UNITS = ["个", "米", "卷", "套", "盒", "包"];

/** What a new company starts with; its own list can be changed in the admin. */
export const DEFAULT_MATERIALS: { name: string; unit: string }[] = [
  { name: "1.0 线", unit: "米" },
  { name: "1.5 线", unit: "米" },
  { name: "2.5 线", unit: "米" },
  { name: "LED 灯", unit: "个" },
  { name: "开关", unit: "个" },
  { name: "插座", unit: "个" },
  { name: "底盒", unit: "个" },
  { name: "毛巾架", unit: "个" },
  { name: "三合一浴霸", unit: "个" },
  { name: "排气扇", unit: "个" },
];

export interface Material {
  id: string;
  name: string;
  unit: string;
  /** false = no longer offered when recording; history is kept. */
  active: boolean;
  /** Time to buy more when the stock is at or below this; null = no reminder. */
  minQuantity: number | null;
}

const Name = z.string().trim().min(1).max(100);
export const CreateMaterialInput = z.object({ name: Name, unit: z.string().trim().min(1).max(10) });
export type CreateMaterialInput = z.infer<typeof CreateMaterialInput>;

/** The unit can't change: earlier quantities were counted in it. */
export const UpdateMaterialInput = z.object({
  name: Name.optional(), active: z.boolean().optional(),
  minQuantity: z.number().min(0).max(1_000_000).nullable().optional(),
});
export type UpdateMaterialInput = z.infer<typeof UpdateMaterialInput>;

export const RecordMaterialsInput = z.object({
  /** Chosen by the phone, so sending the same record again adds nothing. */
  id: z.string().uuid().optional(),
  move: MaterialMove,
  at: z.string().datetime(),
  /**
   * Van or warehouse it was taken from, or goes back to. null for what was brought = bought on the way,
   * so it never was in stock. Left out = that person's van, or the warehouse.
   */
  placeId: z.string().uuid().nullable().optional(),
  /** Whose materials, when the office records it for someone; the sender otherwise. */
  employeeId: z.string().uuid().optional(),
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
});
export type RecordMaterialsInput = z.input<typeof RecordMaterialsInput>;

export interface MaterialRecord {
  id: string;
  siteId: string;
  employeeId: string;
  employeeName: string;
  move: MaterialMove;
  at: string;
  /** Where it was taken from or went back to; null = bought on the way, or left on the site. */
  placeId: string | null;
  lines: { name: string; unit: string; quantity: number }[];
}

export interface MaterialStock {
  name: string;
  unit: string;
  brought: number;
  takenBack: number;
  /** Known up to the last count. */
  used: number;
  /** Found by counting without anyone having recorded bringing it. */
  unrecorded: number;
  /** What should be on the site: the last count plus what came after it. */
  onSite: number;
  /** When something was brought that hasn't been counted since; null when all is counted. */
  uncountedSince: string | null;
}

export interface MaterialUse {
  siteId: string;
  at: string;
  name: string;
  unit: string;
  quantity: number;
}

const round = (n: number) => Math.round(n * 100) / 100;

/** Goes through one site's records in time order: stock per material, and what each count showed was used. */
export function materialStock(records: MaterialRecord[]): { stock: MaterialStock[]; uses: MaterialUse[] } {
  const stock = new Map<string, MaterialStock>();
  const uses: MaterialUse[] = [];
  const ordered = [...records].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  for (const { siteId, move, at, lines } of ordered) {
    for (const { name, unit, quantity } of lines) {
      const key = `${name.toLowerCase()} ${unit}`;
      const s = stock.get(key) ?? { name, unit, brought: 0, takenBack: 0, used: 0, unrecorded: 0, onSite: 0, uncountedSince: null };
      stock.set(key, s);
      if (move === "brought") {
        s.brought = round(s.brought + quantity);
        s.onSite = round(s.onSite + quantity);
        if (quantity) s.uncountedSince = at;
        continue;
      }
      // Counting more than expected takes back what earlier counts called used, but never below nothing.
      const missing = round(s.onSite - quantity);
      const used = Math.max(missing, -s.used);
      s.unrecorded = round(s.unrecorded + used - missing);
      if (used) uses.push({ siteId, at, name, unit, quantity: used });
      s.used = round(s.used + used);
      s.onSite = move === "left_on_site" ? quantity : 0;
      if (move === "taken_back") s.takenBack = round(s.takenBack + quantity);
      s.uncountedSince = null;
    }
  }
  return { stock: [...stock.values()], uses };
}

/** Materials on a site whose leftovers still have to be recorded; null when there are none. */
export function uncounted(stock: MaterialStock[]): { count: number; since: string } | null {
  const open = stock.flatMap((s) => (s.uncountedSince ? [s.uncountedSince] : []));
  return open.length ? { count: open.length, since: open.sort().at(-1)! } : null;
}

export const quantityText = (m: { quantity: number; unit: string }) => `${round(m.quantity)} ${m.unit}`;

/** "带来 200 米，用了 120 米，剩 80 米" */
export function stockText(s: MaterialStock): string {
  const q = (quantity: number) => quantityText({ quantity, unit: s.unit });
  const parts = [`带来 ${q(s.brought)}`];
  if (s.used > 0) parts.push(`用了 ${q(s.used)}`);
  if (s.unrecorded) parts.push(`剩的比带来的多 ${q(s.unrecorded)}，可能有人带来没记`);
  if (s.takenBack) parts.push(`带走 ${q(s.takenBack)}`);
  if (!s.uncountedSince) parts.push(s.onSite ? `工地剩 ${q(s.onSite)}` : "没有剩");
  return parts.join("，");
}

const MOVE_LABELS: Record<MaterialMove, string> = {
  brought: "带来",
  left_on_site: "剩下，留在工地",
  taken_back: "剩下，带走了",
};

export const moveLabel = (r: Pick<MaterialRecord, "move" | "placeId">) =>
  r.move === "brought" && !r.placeId ? "带来（新买的）" : MOVE_LABELS[r.move];

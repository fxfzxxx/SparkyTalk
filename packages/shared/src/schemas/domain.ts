import { z } from "zod";
import { LocationSource, ProgressStatus, Role, SchedulePeriod, Stage, SiteVisitEventType } from "../enums";

const Id = z.string().uuid();
const LocalDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD");

export const Employee = z.object({
  id: Id,
  name: z.string().min(1),
  /** Nicknames used in speech, e.g. "小张", "Zhang", "Johnny". Used by AI entity matching. */
  aliases: z.array(z.string()),
  role: Role,
  phone: z.string().nullable(),
});
export type Employee = z.infer<typeof Employee>;

const Names = z.array(z.string().trim().min(1).max(100)).max(30);
const OptionalText = z.string().trim().max(500).nullable();

export const CreateEmployeeInput = z.object({
  name: z.string().trim().min(1).max(100),
  aliases: Names.default([]),
  role: Role,
  phone: OptionalText.default(null),
});
export type CreateEmployeeInput = z.input<typeof CreateEmployeeInput>;

export const UpdateEmployeeInput = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  aliases: Names.optional(),
  role: Role.optional(),
  phone: OptionalText.optional(),
  /** false = left the company: can't sign in or be scheduled, history is kept. */
  active: z.boolean().optional(),
});
export type UpdateEmployeeInput = z.infer<typeof UpdateEmployeeInput>;

export const SetLoginInput = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9._-]{3,30}$/),
  password: z.string().min(8).max(200),
});
export type SetLoginInput = z.input<typeof SetLoginInput>;

export const GeoPoint = z.object({ lat: z.number(), lng: z.number() });
export type GeoPoint = z.infer<typeof GeoPoint>;

export const Geofence = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("circle"), center: GeoPoint, radiusM: z.number().positive() }),
  z.object({ kind: z.literal("polygon"), points: z.array(GeoPoint).min(3) }),
]);
export type Geofence = z.infer<typeof Geofence>;

export const Room = z.object({
  id: Id,
  name: z.string(),
  sortOrder: z.number().int(),
});
export type Room = z.infer<typeof Room>;

export const Level = z.object({
  id: Id,
  name: z.string(),
  sortOrder: z.number().int(),
  rooms: z.array(Room),
});
export type Level = z.infer<typeof Level>;

/** Site-level work not tied to a room, e.g. mains cable or switchboard. */
export const SiteItem = z.object({
  id: Id,
  name: z.string(),
  /** Other names used in speech, e.g. "主电缆", "mains". Used by AI matching. */
  aliases: z.array(z.string()),
  status: ProgressStatus,
  remainingDays: z.number().nullable(),
});
export type SiteItem = z.infer<typeof SiteItem>;

/** Work items every new site starts with; sites can add or remove their own. */
export const DEFAULT_SITE_ITEMS: { name: string; aliases: string[] }[] = [
  { name: "主线缆", aliases: ["主电缆", "进户线", "mains", "main cable", "sub-main", "submain"] },
  { name: "电表箱", aliases: ["表箱", "meter box"] },
  { name: "配电箱", aliases: ["总闸箱", "配电板", "switchboard", "board"] },
  { name: "户外", aliases: ["室外", "外墙灯", "outdoor", "external", "outside lights"] },
];

export const Site = z.object({
  id: Id,
  /** What people call it: official address, "Lot 23, Stage 2", or "老王那个新房". */
  displayName: z.string().min(1),
  officialAddress: z.string().nullable(),
  /** Legal description from the plans, e.g. "Lot 23 DP 512345". */
  legalDescription: z.string().nullable(),
  aliases: z.array(z.string()),
  location: GeoPoint.nullable(),
  geofence: Geofence.nullable(),
  locationSource: LocationSource.nullable(),
  floorAreaM2: z.number().nullable(),
  /** Finished or lost: hidden from scheduling and AI matching, history is kept. */
  archived: z.boolean(),
  levels: z.array(Level),
  items: z.array(SiteItem),
});
export type Site = z.infer<typeof Site>;

/** How many rooms are waiting on each stage; `finished` rooms have every stage done. */
export type RoomsByStage = Record<Stage | "finished", number>;

/** Site as listed by the API. `done`/`total` count room × stage cells plus work items. */
export interface SiteRow extends Site {
  progress: { done: number; total: number; rooms: RoomsByStage };
  /** Materials brought here whose leftovers nobody has recorded yet, and when the last came. */
  uncounted: { count: number; since: string } | null;
}

/** Overall progress of a site from its finished room × stage cells. */
export function siteProgressTotals(
  site: Pick<Site, "levels" | "items">,
  doneCells: { roomId: string; stage: Stage }[],
): SiteRow["progress"] {
  const stages = Stage.options;
  const rooms: RoomsByStage = { prewire: 0, rough_in: 0, fit_off: 0, testing: 0, certification: 0, finished: 0 };
  const doneByRoom = new Map<string, Set<Stage>>();
  for (const c of doneCells) doneByRoom.set(c.roomId, (doneByRoom.get(c.roomId) ?? new Set()).add(c.stage));
  let done = site.items.filter((i) => i.status === "done").length;
  let total = site.items.length;
  for (const room of site.levels.flatMap((l) => l.rooms)) {
    const finished = doneByRoom.get(room.id) ?? new Set();
    rooms[stages.find((s) => !finished.has(s)) ?? "finished"]++;
    done += finished.size;
    total += stages.length;
  }
  return { done, total, rooms };
}

export const CreateSiteInput = z.object({
  displayName: z.string().min(1),
  officialAddress: z.string().nullable().default(null),
  legalDescription: z.string().nullable().default(null),
  aliases: z.array(z.string()).default([]),
  floorAreaM2: z.number().nullable().default(null),
  levels: z
    .array(z.object({ name: z.string().min(1), rooms: z.array(z.string().min(1)) }))
    .default([]),
});
export type CreateSiteInput = z.infer<typeof CreateSiteInput>;

export const UpdateSiteInput = z.object({
  displayName: z.string().trim().min(1).max(200).optional(),
  officialAddress: OptionalText.optional(),
  legalDescription: OptionalText.optional(),
  aliases: Names.optional(),
  floorAreaM2: z.number().positive().nullable().optional(),
  archived: z.boolean().optional(),
  /**
   * The whole new structure, in order. Levels/rooms with an id are kept (and renamed or moved),
   * those without are added, and existing ones left out are deleted with their progress.
   */
  levels: z
    .array(
      z.object({
        id: Id.optional(),
        name: z.string().trim().min(1).max(100),
        rooms: z.array(z.object({ id: Id.optional(), name: z.string().trim().min(1).max(100) })).max(200),
      }),
    )
    .max(50)
    .optional(),
});
export type UpdateSiteInput = z.infer<typeof UpdateSiteInput>;

/** When it happened, for records a phone sends later. Defaults to now. */
const RecordedAt = z.string().datetime().optional();

const RemainingDays = z.number().min(0).max(365).nullable().default(null);

/** Set one or more matrix cells by hand. */
export const SetRoomProgressInput = z.object({
  updates: z
    .array(z.object({ roomId: Id, stage: Stage, status: ProgressStatus, remainingDays: RemainingDays }))
    .min(1)
    .max(1000),
  at: RecordedAt,
});
export type SetRoomProgressInput = z.input<typeof SetRoomProgressInput>;

export const SetSiteItemStatusInput = z.object({ status: ProgressStatus, remainingDays: RemainingDays, at: RecordedAt });
export type SetSiteItemStatusInput = z.input<typeof SetSiteItemStatusInput>;

/** Chosen by the phone, so sending the same record again after a lost answer adds nothing. */
const ClientId = Id.optional();

export const AddSiteNoteInput = z.object({ id: ClientId, note: z.string().trim().min(1).max(2000) });
export type AddSiteNoteInput = z.infer<typeof AddSiteNoteInput>;

export const AddSiteItemInput = z.object({
  name: z.string().trim().min(1),
  aliases: z.array(z.string()).default([]),
});
export type AddSiteItemInput = z.input<typeof AddSiteItemInput>;

/** Room × stage matrix cells plus recent notes, for the owner's site view. */
export interface SiteProgress {
  rooms: { roomId: string; stage: Stage; status: ProgressStatus; remainingDays: number | null }[];
  notes: { id: string; note: string; createdByName: string; createdAt: string }[];
}

export const SetSiteLocationInput = z.object({
  location: GeoPoint,
  geofence: Geofence.nullable().default(null),
  source: LocationSource,
});
export type SetSiteLocationInput = z.infer<typeof SetSiteLocationInput>;

export const Job = z.object({
  id: Id,
  siteId: Id,
  title: z.string(),
  stage: Stage.nullable(),
  notes: z.string().nullable(),
});
export type Job = z.infer<typeof Job>;

/** The *plan*: who should be where on which day. */
export const ScheduleEntry = z.object({
  id: Id,
  jobId: Id,
  siteId: Id,
  employeeId: Id,
  date: LocalDateSchema,
  notes: z.string().nullable(),
});
export type ScheduleEntry = z.infer<typeof ScheduleEntry>;

const CalendarDate = LocalDateSchema.refine(
  (v) => {
    const d = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
  },
  "not a real date",
);

/** Schedule by hand: one entry per employee × date. */
export const CreateScheduleInput = z.object({
  employeeIds: z.array(Id).min(1).max(50),
  dates: z.array(CalendarDate).min(1).max(31),
  siteId: Id,
  period: SchedulePeriod.default("day"),
  stage: Stage.nullable().default(null),
  /** What to do; defaults to the stage name. */
  title: OptionalText.default(null),
  notes: OptionalText.default(null),
});
export type CreateScheduleInput = z.input<typeof CreateScheduleInput>;

export const UpdateScheduleInput = z.object({
  employeeId: Id,
  date: CalendarDate,
  siteId: Id,
  period: SchedulePeriod,
  stage: Stage.nullable(),
  title: OptionalText,
  notes: OptionalText,
});
export type UpdateScheduleInput = z.infer<typeof UpdateScheduleInput>;

/** The *actual*: a geofence or manual check-in/out event. */
export const SiteVisitEventInput = z.object({
  id: ClientId,
  siteId: Id,
  type: SiteVisitEventType,
  at: z.string().datetime(),
  location: GeoPoint.nullable().default(null),
});
export type SiteVisitEventInput = z.infer<typeof SiteVisitEventInput>;

export const RoomProgress = z.object({
  roomId: Id,
  stage: Stage,
  status: ProgressStatus,
  remainingDays: z.number().nullable(),
});
export type RoomProgress = z.infer<typeof RoomProgress>;

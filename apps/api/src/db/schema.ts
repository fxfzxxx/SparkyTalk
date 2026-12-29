import type { CountResult, Geofence, GeoPoint, ProposedAction } from "@sparkytalk/shared";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

export const roleEnum = pgEnum("role", ["owner", "admin", "worker"]);
export const stageEnum = pgEnum("stage", [
  "prewire",
  "rough_in",
  "fit_off",
  "testing",
  "certification",
]);
export const progressStatusEnum = pgEnum("progress_status", ["not_started", "in_progress", "done"]);
export const locationSourceEnum = pgEnum("location_source", [
  "geocode",
  "parcel",
  "pin",
  "onsite",
  "learned",
]);
export const scheduleStatusEnum = pgEnum("schedule_status", ["planned", "cancelled", "moved"]);
export const schedulePeriodEnum = pgEnum("schedule_period", ["day", "am", "pm"]);
export const visitTypeEnum = pgEnum("visit_type", [
  "enter",
  "exit",
  "manual_checkin",
  "manual_checkout",
]);
export const stockPlaceKindEnum = pgEnum("stock_place_kind", ["warehouse", "van"]);
export const stockChangeKindEnum = pgEnum("stock_change_kind", ["in", "count"]);
export const materialMoveEnum = pgEnum("material_move", ["brought", "left_on_site", "taken_back"]);
export const proposalKindEnum = pgEnum("proposal_kind", ["command", "blueprint"]);
export const proposalStatusEnum = pgEnum("proposal_status", [
  "pending",
  "confirmed",
  "rejected",
  /** Replaced by a follow-up in the same conversation. */
  "superseded",
]);

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const companyId = () =>
  uuid("company_id")
    .notNull()
    .references(() => companies.id);

export const companies = pgTable("companies", {
  id: id(),
  name: text("name").notNull(),
  createdAt: createdAt(),
});

export const employees = pgTable(
  "employees",
  {
    id: id(),
    companyId: companyId(),
    name: text("name").notNull(),
    /** Login name (lowercase), e.g. "admin". Null = this employee cannot log in. */
    username: text("username").unique(),
    /** scrypt hash (lib/password.ts). Null = no password set, login refused. */
    passwordHash: text("password_hash"),
    aliases: text("aliases").array().notNull().default(sql`'{}'::text[]`),
    role: roleEnum("role").notNull(),
    phone: text("phone"),
    /** false = left the company: no login, not schedulable, history kept. */
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("employees_company_idx").on(t.companyId)],
);

/** Login sessions. Only a SHA-256 of the bearer token is stored. */
export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    tokenHash: text("token_hash").notNull().unique(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_employee_idx").on(t.employeeId)],
);

export const sites = pgTable(
  "sites",
  {
    id: id(),
    companyId: companyId(),
    displayName: text("display_name").notNull(),
    officialAddress: text("official_address"),
    legalDescription: text("legal_description"),
    aliases: text("aliases").array().notNull().default(sql`'{}'::text[]`),
    location: jsonb("location").$type<GeoPoint>(),
    geofence: jsonb("geofence").$type<Geofence>(),
    locationSource: locationSourceEnum("location_source"),
    floorAreaM2: doublePrecision("floor_area_m2"),
    archived: boolean("archived").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("sites_company_idx").on(t.companyId)],
);

export const levels = pgTable("levels", {
  id: id(),
  siteId: uuid("site_id")
    .notNull()
    .references(() => sites.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull(),
});

export const rooms = pgTable("rooms", {
  id: id(),
  levelId: uuid("level_id")
    .notNull()
    .references(() => levels.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull(),
});

export const jobs = pgTable("jobs", {
  id: id(),
  companyId: companyId(),
  siteId: uuid("site_id")
    .notNull()
    .references(() => sites.id),
  title: text("title").notNull(),
  stage: stageEnum("stage"),
  notes: text("notes"),
  createdBy: uuid("created_by").references(() => employees.id),
  createdAt: createdAt(),
});

/** The plan: who should be where on which day. */
export const scheduleEntries = pgTable(
  "schedule_entries",
  {
    id: id(),
    companyId: companyId(),
    jobId: uuid("job_id")
      .notNull()
      .references(() => jobs.id),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id),
    date: date("date", { mode: "string" }).notNull(),
    period: schedulePeriodEnum("period").notNull().default("day"),
    status: scheduleStatusEnum("status").notNull().default("planned"),
    notes: text("notes"),
    createdAt: createdAt(),
  },
  (t) => [index("schedule_company_date_idx").on(t.companyId, t.date)],
);

/** Audit log of plan changes: who changed what, when and why. */
export const scheduleChanges = pgTable("schedule_changes", {
  id: id(),
  companyId: companyId(),
  fromEntryId: uuid("from_entry_id").references(() => scheduleEntries.id),
  toEntryId: uuid("to_entry_id").references(() => scheduleEntries.id),
  changedBy: uuid("changed_by")
    .notNull()
    .references(() => employees.id),
  reason: text("reason"),
  createdAt: createdAt(),
});

/** The actual: geofence and manual check-in/out events. */
export const siteVisits = pgTable(
  "site_visits",
  {
    id: id(),
    companyId: companyId(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id),
    type: visitTypeEnum("type").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull(),
    location: jsonb("location").$type<GeoPoint>(),
    createdAt: createdAt(),
  },
  (t) => [index("site_visits_company_at_idx").on(t.companyId, t.at)],
);

/** Progress matrix: one row per room × stage. */
export const roomProgress = pgTable(
  "room_progress",
  {
    roomId: uuid("room_id")
      .notNull()
      .references(() => rooms.id, { onDelete: "cascade" }),
    stage: stageEnum("stage").notNull(),
    status: progressStatusEnum("status").notNull(),
    remainingDays: doublePrecision("remaining_days"),
    updatedBy: uuid("updated_by").references(() => employees.id),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.roomId, t.stage] })],
);

/**
 * Site-level work that isn't tied to a room (mains cable, switchboard, EV charger…).
 * New sites start with DEFAULT_SITE_ITEMS; each site can add or remove its own.
 */
export const siteItems = pgTable(
  "site_items",
  {
    id: id(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    aliases: text("aliases").array().notNull().default(sql`'{}'::text[]`),
    sortOrder: integer("sort_order").notNull(),
    status: progressStatusEnum("status").notNull().default("not_started"),
    remainingDays: doublePrecision("remaining_days"),
    updatedBy: uuid("updated_by").references(() => employees.id),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("site_items_site_idx").on(t.siteId)],
);

/** Free-text progress remarks that fit neither rooms nor items ("材料没到", "等 inspector"). */
export const siteNotes = pgTable(
  "site_notes",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    note: text("note").notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => employees.id),
    createdAt: createdAt(),
  },
  (t) => [index("site_notes_site_idx").on(t.siteId, t.createdAt)],
);

/**
 * Every change of progress, for "who did what": room_progress and site_items only know the
 * latest. Names are copied because rooms and items can be deleted later.
 */
export const workLog = pgTable(
  "work_log",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id),
    /** The room or work item. */
    targetId: uuid("target_id").notNull(),
    level: text("level"),
    name: text("name").notNull(),
    /** null for work items. */
    stage: stageEnum("stage"),
    status: progressStatusEnum("status").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("work_log_company_at_idx").on(t.companyId, t.at)],
);

/** What the company uses; new companies start with DEFAULT_MATERIALS. */
export const materials = pgTable(
  "materials",
  {
    id: id(),
    companyId: companyId(),
    name: text("name").notNull(),
    unit: text("unit").notNull(),
    sortOrder: integer("sort_order").notNull(),
    active: boolean("active").notNull().default(true),
    minQuantity: doublePrecision("min_quantity"),
    createdAt: createdAt(),
  },
  (t) => [unique("materials_company_name_unit").on(t.companyId, t.name, t.unit)],
);

/** Where stock is kept: every company has a warehouse, and as many vans as it likes. */
export const stockPlaces = pgTable(
  "stock_places",
  {
    id: id(),
    companyId: companyId(),
    name: text("name").notNull(),
    kind: stockPlaceKindEnum("kind").notNull(),
    /** Who drives the van. */
    employeeId: uuid("employee_id").references(() => employees.id),
    active: boolean("active").notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [index("stock_places_company_idx").on(t.companyId)],
);

/** Materials brought to a site, or counted there at the end (packages/shared/src/materials.ts). */
export const materialRecords = pgTable(
  "material_records",
  {
    id: id(),
    companyId: companyId(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id),
    move: materialMoveEnum("move").notNull(),
    /** Taken from or brought back to; null = bought on the way, or left on the site. */
    placeId: uuid("place_id").references(() => stockPlaces.id),
    at: timestamp("at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("material_records_company_site_idx").on(t.companyId, t.siteId, t.at)],
);

/** Deliveries, moves and counts; the rest of the stock follows from material_records (packages/shared/src/inventory.ts). */
export const stockChanges = pgTable(
  "stock_changes",
  {
    id: id(),
    companyId: companyId(),
    materialId: uuid("material_id")
      .notNull()
      .references(() => materials.id),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id),
    placeId: uuid("place_id")
      .notNull()
      .references(() => stockPlaces.id),
    /** Moved from another place instead of bought. */
    fromPlaceId: uuid("from_place_id").references(() => stockPlaces.id),
    kind: stockChangeKindEnum("kind").notNull(),
    quantity: doublePrecision("quantity").notNull(),
    note: text("note"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("stock_changes_company_idx").on(t.companyId, t.materialId, t.at)],
);

/** Someone has to count what is in a van, the warehouse or on a site. */
export const countTasks = pgTable(
  "count_tasks",
  {
    id: id(),
    companyId: companyId(),
    placeId: uuid("place_id").references(() => stockPlaces.id),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "cascade" }),
    assigneeId: uuid("assignee_id")
      .notNull()
      .references(() => employees.id),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => employees.id),
    due: date("due", { mode: "string" }).notNull(),
    note: text("note"),
    createdAt: createdAt(),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    doneAt: timestamp("done_at", { withTimezone: true }),
    doneBy: uuid("done_by").references(() => employees.id),
    result: jsonb("result").$type<CountResult[]>(),
  },
  (t) => [index("count_tasks_company_idx").on(t.companyId, t.createdAt)],
);

export const materialLines = pgTable(
  "material_lines",
  {
    recordId: uuid("record_id")
      .notNull()
      .references(() => materialRecords.id, { onDelete: "cascade" }),
    materialId: uuid("material_id")
      .notNull()
      .references(() => materials.id),
    quantity: doublePrecision("quantity").notNull(),
  },
  (t) => [primaryKey({ columns: [t.recordId, t.materialId] })],
);

/**
 * Every AI interpretation, kept for review and evaluation.
 * Nothing is applied until a person confirms it.
 */
export const aiProposals = pgTable("ai_proposals", {
  id: id(),
  companyId: companyId(),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => employees.id),
  kind: proposalKindEnum("kind").notNull(),
  input: text("input").notNull(),
  output: jsonb("output").$type<{ summary?: string; actions?: ProposedAction[] } & Record<string, unknown>>().notNull(),
  promptVersion: text("prompt_version").notNull(),
  model: text("model").notNull(),
  status: proposalStatusEnum("status").notNull().default("pending"),
  /** Previous turn of the same conversation; the AI sees the whole chain. */
  parentId: uuid("parent_id").references((): AnyPgColumn => aiProposals.id),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  createdAt: createdAt(),
});

import { zValidator } from "@hono/zod-validator";
import {
  CreateScheduleInput,
  STAGE_LABELS,
  UpdateScheduleInput,
  addDays,
  isLocalDate,
  nzDate,
  type Stage,
} from "@sparkytalk/shared";
import { and, asc, eq, gte, inArray, lt, lte, type SQL } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/client";
import {
  employees,
  jobs,
  scheduleChanges,
  scheduleEntries,
  sites,
  siteVisits,
} from "../db/schema";
import { requireManager, type AppEnv } from "../lib/auth";
import { idParam } from "../lib/http";

const MAX_RANGE_DAYS = 62;

function planFor(companyId: string, date: string, employeeId?: string) {
  return planWhere(
    companyId,
    eq(scheduleEntries.date, date),
    employeeId ? eq(scheduleEntries.employeeId, employeeId) : undefined,
  );
}

/** Schedule entries joined with job/site/employee names. */
function planWhere(companyId: string, ...filters: (SQL | undefined)[]) {
  return db
    .select({
      id: scheduleEntries.id,
      date: scheduleEntries.date,
      period: scheduleEntries.period,
      status: scheduleEntries.status,
      notes: scheduleEntries.notes,
      employeeId: employees.id,
      employeeName: employees.name,
      jobId: jobs.id,
      jobTitle: jobs.title,
      stage: jobs.stage,
      siteId: sites.id,
      siteName: sites.displayName,
      siteLocation: sites.location,
      siteGeofence: sites.geofence,
    })
    .from(scheduleEntries)
    .innerJoin(employees, eq(employees.id, scheduleEntries.employeeId))
    .innerJoin(jobs, eq(jobs.id, scheduleEntries.jobId))
    .innerJoin(sites, eq(sites.id, scheduleEntries.siteId))
    .where(and(eq(scheduleEntries.companyId, companyId), ...filters))
    .orderBy(
      asc(scheduleEntries.date),
      asc(employees.name),
      asc(scheduleEntries.period),
      asc(scheduleEntries.createdAt),
    );
}

/**
 * Site visit events for a NZ calendar day. Uses a ±1 day UTC window and then
 * filters by NZ date, which avoids hand-rolling DST offsets.
 */
async function visitsOn(companyId: string, date: string, employeeId?: string) {
  const start = new Date(`${date}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - 1);
  const end = new Date(`${date}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 2);
  const rows = await db
    .select({
      employeeId: siteVisits.employeeId,
      employeeName: employees.name,
      siteId: siteVisits.siteId,
      siteName: sites.displayName,
      type: siteVisits.type,
      at: siteVisits.at,
    })
    .from(siteVisits)
    .innerJoin(sites, eq(sites.id, siteVisits.siteId))
    .innerJoin(employees, eq(employees.id, siteVisits.employeeId))
    .where(
      and(
        eq(siteVisits.companyId, companyId),
        gte(siteVisits.at, start),
        lt(siteVisits.at, end),
        employeeId ? eq(siteVisits.employeeId, employeeId) : undefined,
      ),
    )
    .orderBy(asc(siteVisits.at));
  return rows.filter((r) => nzDate(r.at) === date);
}

function dateParam(value: string | undefined) {
  if (value === undefined) return nzDate();
  return isLocalDate(value) ? value : null;
}

const jobTitle = (title: string | null, stage: Stage | null) =>
  title || (stage ? STAGE_LABELS[stage].zh : "到场干活");

/** null when the site and all employees exist, belong to the company and are in use. */
async function checkTargets(companyId: string, siteId: string, employeeIds: string[]) {
  const [siteRows, staff] = await Promise.all([
    db
      .select({ id: sites.id })
      .from(sites)
      .where(and(eq(sites.id, siteId), eq(sites.companyId, companyId), eq(sites.archived, false))),
    db
      .select({ id: employees.id })
      .from(employees)
      .where(
        and(
          inArray(employees.id, employeeIds),
          eq(employees.companyId, companyId),
          eq(employees.active, true),
        ),
      ),
  ]);
  if (!siteRows.length) return "unknown_site";
  if (staff.length !== new Set(employeeIds).size) return "unknown_employee";
  return null;
}

const RangeQuery = z.object({
  from: z.string().refine(isLocalDate),
  to: z.string().refine(isLocalDate),
  siteId: z.string().uuid().optional(),
});

export const scheduleRoutes = new Hono<AppEnv>()
  /** Boss board: plan vs actual for everyone on a day. */
  .get("/", async (c) => {
    const date = dateParam(c.req.query("date"));
    if (!date) return c.json({ error: "date must be YYYY-MM-DD" }, 400);
    const { companyId } = c.get("user");
    const [plan, visits] = await Promise.all([planFor(companyId, date), visitsOn(companyId, date)]);
    return c.json({ date, plan, visits });
  })
  /** Week view and a site's upcoming work: planned entries only. */
  .get("/range", requireManager, zValidator("query", RangeQuery), async (c) => {
    const { from, to, siteId } = c.req.valid("query");
    if (to > addDays(from, MAX_RANGE_DAYS)) return c.json({ error: "range_too_long" }, 400);
    const plan = await planWhere(
      c.get("user").companyId,
      gte(scheduleEntries.date, from),
      lte(scheduleEntries.date, to),
      eq(scheduleEntries.status, "planned"),
      siteId ? eq(scheduleEntries.siteId, siteId) : undefined,
    );
    return c.json({ plan });
  })
  .post("/", requireManager, zValidator("json", CreateScheduleInput), async (c) => {
    const user = c.get("user");
    const input = c.req.valid("json");
    const problem = await checkTargets(user.companyId, input.siteId, input.employeeIds);
    if (problem) return c.json({ error: problem }, 422);
    const values = [...new Set(input.dates)].flatMap((date) =>
      [...new Set(input.employeeIds)].map((employeeId) => ({ date, employeeId })),
    );
    await db.transaction(async (tx) => {
      const [job] = await tx
        .insert(jobs)
        .values({
          companyId: user.companyId,
          siteId: input.siteId,
          title: jobTitle(input.title, input.stage),
          stage: input.stage,
          createdBy: user.id,
        })
        .returning({ id: jobs.id });
      await tx.insert(scheduleEntries).values(
        values.map((v) => ({
          ...v,
          companyId: user.companyId,
          jobId: job!.id,
          siteId: input.siteId,
          period: input.period,
          notes: input.notes || null,
        })),
      );
    });
    return c.json({ created: values.length }, 201);
  })
  /**
   * Edit an entry. Changing who/where/when closes the old entry as "moved" and opens a new one,
   * so plan vs actual can still show what was planned before.
   */
  .put("/:id", requireManager, idParam, zValidator("json", UpdateScheduleInput), async (c) => {
    const user = c.get("user");
    const input = c.req.valid("json");
    const problem = await checkTargets(user.companyId, input.siteId, [input.employeeId]);
    if (problem) return c.json({ error: problem }, 422);

    const id = await db.transaction(async (tx) => {
      const [old] = await tx
        .select()
        .from(scheduleEntries)
        .where(
          and(
            eq(scheduleEntries.id, c.req.valid("param").id),
            eq(scheduleEntries.companyId, user.companyId),
            eq(scheduleEntries.status, "planned"),
          ),
        )
        .for("update");
      if (!old) return null;
      const [oldJob] = await tx.select().from(jobs).where(eq(jobs.id, old.jobId));

      // A job can be shared by several people and days, so an edit never changes it in place.
      const title = jobTitle(input.title, input.stage);
      let jobId = old.jobId;
      if (oldJob!.siteId !== input.siteId || oldJob!.title !== title || oldJob!.stage !== input.stage) {
        const [job] = await tx
          .insert(jobs)
          .values({
            companyId: user.companyId,
            siteId: input.siteId,
            title,
            stage: input.stage,
            createdBy: user.id,
          })
          .returning({ id: jobs.id });
        jobId = job!.id;
      }

      const next = {
        jobId,
        siteId: input.siteId,
        employeeId: input.employeeId,
        date: input.date,
        period: input.period,
        notes: input.notes || null,
      };
      const moved =
        old.siteId !== next.siteId ||
        old.employeeId !== next.employeeId ||
        old.date !== next.date ||
        old.period !== next.period;
      if (!moved) {
        await tx.update(scheduleEntries).set(next).where(eq(scheduleEntries.id, old.id));
        return old.id;
      }
      await tx
        .update(scheduleEntries)
        .set({ status: "moved" })
        .where(eq(scheduleEntries.id, old.id));
      const [entry] = await tx
        .insert(scheduleEntries)
        .values({ companyId: user.companyId, ...next })
        .returning({ id: scheduleEntries.id });
      await tx.insert(scheduleChanges).values({
        companyId: user.companyId,
        fromEntryId: old.id,
        toEntryId: entry!.id,
        changedBy: user.id,
      });
      return entry!.id;
    });
    if (!id) return c.json({ error: "not_found" }, 404);
    return c.json({ id });
  })
  .delete("/:id", requireManager, idParam, async (c) => {
    const user = c.get("user");
    const done = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(scheduleEntries)
        .set({ status: "cancelled" })
        .where(
          and(
            eq(scheduleEntries.id, c.req.valid("param").id),
            eq(scheduleEntries.companyId, user.companyId),
            eq(scheduleEntries.status, "planned"),
          ),
        )
        .returning({ id: scheduleEntries.id });
      if (!row) return false;
      await tx
        .insert(scheduleChanges)
        .values({ companyId: user.companyId, fromEntryId: row.id, changedBy: user.id });
      return true;
    });
    if (!done) return c.json({ error: "not_found" }, 404);
    return c.json({ ok: true });
  })
  /** Phone app: my jobs and my own arrivals/departures for a day. */
  .get("/me", async (c) => {
    const date = dateParam(c.req.query("date"));
    if (!date) return c.json({ error: "date must be YYYY-MM-DD" }, 400);
    const user = c.get("user");
    const [plan, visits] = await Promise.all([
      planFor(user.companyId, date, user.id),
      visitsOn(user.companyId, date, user.id),
    ]);
    return c.json({ date, plan, visits });
  });

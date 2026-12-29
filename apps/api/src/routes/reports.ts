import { zValidator } from "@hono/zod-validator";
import { addDays, buildWorkReport, isLocalDate } from "@sparkytalk/shared";
import { and, asc, eq, gte, lt } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/client";
import { employees, siteNotes, siteVisits, sites, workLog } from "../db/schema";
import { requireManager, type AppEnv } from "../lib/auth";
import { loadMaterialRecords } from "../lib/materials";

const MAX_DAYS = 366;
const LocalDate = z.string().refine((v) => isLocalDate(v) && !Number.isNaN(Date.parse(v)));
const Period = z
  .object({ from: LocalDate, to: LocalDate })
  .refine((p) => p.from <= p.to && addDays(p.from, MAX_DAYS) > p.to);

export const reportRoutes = new Hono<AppEnv>()
  /** Hours, finished work and materials between two dates (inclusive), for the owner and the office. */
  .get("/work", requireManager, zValidator("query", Period), async (c) => {
    const { companyId } = c.get("user");
    const { from, to } = c.req.valid("query");
    // A day wider on both sides; buildWorkReport picks the New Zealand dates.
    const start = new Date(`${addDays(from, -1)}T00:00:00Z`);
    const end = new Date(`${addDays(to, 2)}T00:00:00Z`);
    const [people, siteList, visits, work, notes, materials] = await Promise.all([
      db.select({ id: employees.id, name: employees.name }).from(employees).where(eq(employees.companyId, companyId)).orderBy(asc(employees.name)),
      db.select({ id: sites.id, name: sites.displayName }).from(sites).where(eq(sites.companyId, companyId)).orderBy(asc(sites.displayName)),
      db
        .select({ employeeId: siteVisits.employeeId, siteId: siteVisits.siteId, type: siteVisits.type, at: siteVisits.at })
        .from(siteVisits)
        .where(and(eq(siteVisits.companyId, companyId), gte(siteVisits.at, start), lt(siteVisits.at, end)))
        .orderBy(asc(siteVisits.at)),
      db
        .select()
        .from(workLog)
        .where(and(eq(workLog.companyId, companyId), gte(workLog.at, start), lt(workLog.at, end)))
        .orderBy(asc(workLog.at)),
      db
        .select({ employeeId: siteNotes.createdBy, siteId: siteNotes.siteId, at: siteNotes.createdAt, note: siteNotes.note })
        .from(siteNotes)
        .where(and(eq(siteNotes.companyId, companyId), gte(siteNotes.createdAt, start), lt(siteNotes.createdAt, end)))
        .orderBy(asc(siteNotes.createdAt)),
      loadMaterialRecords(db, companyId, { before: end }),
    ]);
    const iso = <T extends { at: Date }>(rows: T[]) => rows.map((r) => ({ ...r, at: r.at.toISOString() }));
    return c.json(
      buildWorkReport({ from, to, people, sites: siteList, visits: iso(visits), work: iso(work), notes: iso(notes), materials }),
    );
  });

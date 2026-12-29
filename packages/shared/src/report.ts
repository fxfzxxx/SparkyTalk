/**
 * Work summary for a period: who was where for how long, what they finished and which materials
 * were used. Built from recorded facts only; every total is counted here, not by AI.
 */
import type { VisitRow } from "./api-client";
import { nzDate, type LocalDate } from "./dates";
import { STAGE_LABELS, Stage, type ProgressStatus } from "./enums";
import { materialStock, type MaterialMove, type MaterialRecord, type MaterialStock } from "./materials";
import { nzMinutes, toStays } from "./timeline";

/** One change of a room's stage or a work item. */
export interface WorkEvent {
  employeeId: string;
  siteId: string;
  at: string;
  /** The room or work item. */
  targetId: string;
  /** null for work items. */
  level: string | null;
  name: string;
  stage: Stage | null;
  status: ProgressStatus;
}

interface Fact {
  employeeId: string;
  siteId: string;
  date: LocalDate;
}
export interface ReportStay extends Fact {
  start: number;
  end: number | null;
  /** null when someone forgot to check out: the time isn't known, so it isn't counted. */
  minutes: number | null;
}
export type ReportWork = Fact & Pick<WorkEvent, "level" | "name" | "stage" | "status">;
export type ReportNote = Fact & { note: string };
export type ReportMove = Fact & { move: MaterialMove; name: string; unit: string; quantity: number };

export interface WorkReport {
  from: LocalDate;
  to: LocalDate;
  people: { id: string; name: string }[];
  sites: { id: string; name: string }[];
  stays: ReportStay[];
  work: ReportWork[];
  notes: ReportNote[];
  moves: ReportMove[];
  uses: { siteId: string; date: LocalDate; name: string; unit: string; quantity: number }[];
  /** Per site at the end of the period. */
  stock: (MaterialStock & { siteId: string })[];
}

export function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = groups.get(k);
    if (group) group.push(item);
    else groups.set(k, [item]);
  }
  return groups;
}

export function buildWorkReport(input: {
  from: LocalDate;
  to: LocalDate;
  people: WorkReport["people"];
  sites: WorkReport["sites"];
  /** In time order; events outside the period are ignored. */
  visits: Pick<VisitRow, "employeeId" | "siteId" | "type" | "at">[];
  work: WorkEvent[];
  notes: { employeeId: string; siteId: string; at: string; note: string }[];
  /** From the very first one, to know the stock at the start of the period. */
  materials: MaterialRecord[];
  now?: Date;
}): WorkReport {
  const { from, to, people, sites, now = new Date() } = input;
  const today = nzDate(now);
  const day = (at: string) => nzDate(new Date(at));
  const inPeriod = (at: string) => day(at) >= from && day(at) <= to;

  const stays: ReportStay[] = [];
  const perDay = groupBy(
    input.visits.filter((v) => inPeriod(v.at)),
    (v) => `${v.employeeId} ${day(v.at)}`,
  );
  for (const visits of perDay.values()) {
    const { employeeId, at } = visits[0]!;
    const date = day(at);
    for (const s of toStays(visits.map((v) => ({ ...v, siteName: "" })))) {
      const end = s.end ?? (date === today ? Math.max(s.start, nzMinutes(now)) : null);
      stays.push({ employeeId, siteId: s.siteId, date, start: s.start, end: s.end, minutes: end === null ? null : end - s.start });
    }
  }

  // Where each room × stage and work item ended up in the period, credited to who recorded that.
  const last = new Map<string, WorkEvent>();
  for (const w of [...input.work].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
    if (inPeriod(w.at)) last.set(`${w.targetId} ${w.stage}`, w);
  }
  const work = [...last.values()]
    .filter((w) => w.status !== "not_started")
    .map(({ employeeId, siteId, at, level, name, stage, status }) => ({ employeeId, siteId, date: day(at), level, name, stage, status }));

  const upToEnd = input.materials.filter((m) => day(m.at) <= to);
  const perSite = [...groupBy(upToEnd, (m) => m.siteId)].map(([siteId, records]) => ({ siteId, ...materialStock(records) }));
  const byDate = <T extends { date: LocalDate }>(rows: T[]) => rows.sort((a, b) => a.date.localeCompare(b.date));
  return {
    from,
    to,
    people,
    sites,
    stays: stays.sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start),
    work: byDate(work),
    notes: byDate(input.notes.filter((n) => inPeriod(n.at)).map(({ at, ...n }) => ({ ...n, date: day(at) }))),
    moves: byDate(
      upToEnd
        .filter((m) => inPeriod(m.at))
        .flatMap(({ employeeId, siteId, at, move, lines }) => lines.map((l) => ({ employeeId, siteId, date: day(at), move, ...l }))),
    ),
    uses: byDate(perSite.flatMap((s) => s.uses).filter((u) => inPeriod(u.at)).map(({ at, ...u }) => ({ ...u, date: day(at) }))),
    stock: perSite.flatMap(({ siteId, stock }) => stock.map((s) => ({ ...s, siteId }))),
  };
}

/** Adds up quantities per material, in the order they first appear. */
export function sumMaterials(lines: { name: string; unit: string; quantity: number }[]) {
  return [...groupBy(lines, (l) => `${l.name.toLowerCase()} ${l.unit}`).values()].map((group) => ({
    name: group[0]!.name,
    unit: group[0]!.unit,
    quantity: Math.round(group.reduce((n, l) => n + l.quantity, 0) * 100) / 100,
  }));
}

export const totalMinutes = (stays: ReportStay[]) => stays.reduce((n, s) => n + (s.minutes ?? 0), 0);

/** Minutes → "2 小时 10 分" */
export function duration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} 分钟`;
  return m ? `${h} 小时 ${m} 分` : `${h} 小时`;
}

/** Work with the same status as short lines: "拉线" → "一楼：厨房、客厅；二楼：主卧", "工作项" → "主线缆". */
export function describeWork(work: ReportWork[]): { label: string; text: string; count: number }[] {
  const order = [...Stage.options, null];
  return order.flatMap((stage) => {
    const items = work.filter((w) => w.stage === stage);
    if (!items.length) return [];
    const text = stage
      ? [...groupBy(items, (w) => w.level ?? "")].map(([level, rooms]) => `${level}：${rooms.map((r) => r.name).join("、")}`).join("；")
      : items.map((i) => i.name).join("、");
    return [{ label: stage ? STAGE_LABELS[stage].zh : "工作项", text, count: items.length }];
  });
}

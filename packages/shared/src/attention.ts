import type { EmployeeRow, PlanRow, VisitRow } from "./api-client";
import { nzDate, shortDate, type LocalDate } from "./dates";
import type { CountTask } from "./inventory";
import type { SiteRow } from "./schemas/domain";
import { clock, nzMinutes, toStays } from "./timeline";

export interface AttentionItem {
  id: string;
  kind: "off-plan" | "missing" | "clash" | "leftovers" | "count-late" | "no-location" | "idle";
  title: string;
  detail: string;
  reason: string;
  level: "high" | "medium" | "low";
  /** The site or person to open. */
  siteId: string | null;
  employeeId: string | null;
}

export const ATTENTION_LABEL: Record<AttentionItem["kind"], string> = {
  "off-plan": "去了计划外工地",
  missing: "没有到场",
  clash: "时间重叠",
  leftovers: "剩余材料没记",
  "count-late": "盘点没做完",
  "no-location": "工地未定位",
  idle: "没有安排",
};

const LEVELS = { high: 0, medium: 1, low: 2 };
/** Minutes after midnight when someone with morning / afternoon work should have arrived. */
const LATE = { morning: 9 * 60, afternoon: 13 * 60 };

/** Two entries clash unless one is the morning and the other the afternoon. */
export function clashes(entries: Pick<PlanRow, "period">[]) {
  return entries.some((a, i) =>
    entries.slice(i + 1).some((b) => a.period === "day" || b.period === "day" || a.period === b.period),
  );
}

/** What the owner should look at for one day. Plain rules, no AI (CLAUDE.md §5). */
export function attentionItems(input: {
  date: LocalDate;
  plan: PlanRow[];
  visits: VisitRow[];
  staff: EmployeeRow[];
  sites: SiteRow[];
  tasks?: CountTask[];
  now?: Date;
}): AttentionItem[] {
  const { date, visits, staff, sites, now = new Date() } = input;
  const plan = input.plan.filter((e) => e.status === "planned");
  const today = nzDate(now);
  const minutes = date < today ? 24 * 60 : date > today ? -1 : nzMinutes(now);
  const items: AttentionItem[] = [];

  for (const p of staff) {
    const mine = plan.filter((e) => e.employeeId === p.id);
    const stays = toStays(visits.filter((v) => v.employeeId === p.id));
    const planned = [...new Set(mine.map((e) => e.siteName))].join("、");
    const add = (item: Omit<AttentionItem, "id" | "title" | "siteId" | "employeeId">) =>
      items.push({ id: `${item.kind}-${p.id}`, title: p.name, siteId: null, employeeId: p.id, ...item });

    const off = stays.filter((s) => !mine.some((e) => e.siteId === s.siteId)).at(-1);
    if (off) {
      add({
        kind: "off-plan",
        detail: off.siteName,
        reason: `${clock(off.start)} 到场，${planned ? `原计划 ${planned}` : "当天没有安排"}`,
        level: "high",
      });
    }
    const due = mine.every((e) => e.period === "pm") ? LATE.afternoon : LATE.morning;
    if (mine.length && !stays.length && minutes >= due) {
      add({ kind: "missing", detail: planned, reason: `${shortDate(date)}还没有到场记录`, level: "high" });
    }
    if (clashes(mine)) {
      add({ kind: "clash", detail: planned, reason: "同一时段排了两个工地", level: "medium" });
    }
    if (p.active && p.role === "worker" && !mine.length && !stays.length && date >= today) {
      add({ kind: "idle", detail: "工人", reason: `${shortDate(date)}还没有排工`, level: "low" });
    }
  }
  if (date === today) {
    items.push(...leftoverItems(sites, visits, today));
    for (const t of input.tasks ?? []) {
      if (t.doneAt || t.due >= today) continue;
      items.push({
        id: `count-late-${t.id}`,
        kind: "count-late",
        title: t.assigneeName,
        detail: t.where,
        reason: `${t.where} 要在${shortDate(t.due)}前盘点`,
        level: "medium",
        siteId: null,
        employeeId: t.assigneeId,
      });
    }
  }
  for (const s of sites) {
    const count = new Set(plan.filter((e) => e.siteId === s.id).map((e) => e.employeeId)).size;
    if (s.location || s.archived || !count) continue;
    items.push({
      id: `no-location-${s.id}`,
      kind: "no-location",
      title: s.displayName,
      detail: s.officialAddress ?? s.legalDescription ?? "地址未填写",
      reason: `安排了 ${count} 人，但不能自动记录到场`,
      level: "medium",
      siteId: s.id,
      employeeId: null,
    });
  }
  return items.sort((a, b) => LEVELS[a.level] - LEVELS[b.level]);
}

/** Materials that were brought to a site everyone has left since, without a count of what remains. */
function leftoverItems(sites: SiteRow[], visits: VisitRow[], today: LocalDate): AttentionItem[] {
  const people = [...new Set(visits.map((v) => v.employeeId))];
  const stays = people.flatMap((id) => toStays(visits.filter((v) => v.employeeId === id)));
  return sites.flatMap((s) => {
    if (!s.uncounted || s.archived) return [];
    const since = new Date(s.uncounted.since);
    const here = stays.filter((x) => x.siteId === s.id);
    if (here.some((x) => x.end === null)) return [];
    if (nzDate(since) === today && !here.some((x) => x.end! >= nzMinutes(since))) return [];
    return [
      {
        id: `leftovers-${s.id}`,
        kind: "leftovers" as const,
        title: s.displayName,
        detail: `${s.uncounted.count} 种材料`,
        reason: `${shortDate(nzDate(since))}带去的材料还没记剩多少`,
        level: "medium" as const,
        siteId: s.id,
        employeeId: null,
      },
    ];
  });
}

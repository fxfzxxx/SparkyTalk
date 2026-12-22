"use client";

import { PERIOD_LABELS, nzDate, type LocalDate, type PlanRow, type VisitRow } from "@sparkytalk/shared";
import { clock, nzMinutes, toStays, type Stay } from "@/lib/timeline";
import { Avatar, Badge, siteColor, type Tone } from "./ui";

export interface PersonDay {
  id: string;
  name: string;
  plan: PlanRow[];
  visits: VisitRow[];
}

const planned = (p: PersonDay) => p.plan.filter((e) => e.status === "planned");
const isPlanned = (p: PersonDay, siteId: string) => planned(p).some((e) => e.siteId === siteId);
/** Did the person go to a site that is not in the day's plan? */
export const wentOffPlan = (p: PersonDay) => toStays(p.visits).some((s) => !isPlanned(p, s.siteId));

/** One-word state for the day, from the latest arrival or departure. */
export function dayState(p: PersonDay, date: LocalDate): { key: string; tone: Tone; text: string } {
  const stays = toStays(p.visits);
  const last = stays.at(-1);
  if (date > nzDate()) return { key: "future", tone: "neutral", text: "已安排" };
  if (!last) return { key: "missing", tone: planned(p).length ? "warn" : "neutral", text: "未到场" };
  if (last.end !== null) return { key: "left", tone: "neutral", text: "已离场" };
  if (!isPlanned(p, last.siteId)) return { key: "off-plan", tone: "bad", text: "计划外" };
  return { key: "on-site", tone: "good", text: "在场" };
}

/** Dispatch board: each person's plan above what actually happened, on one time axis. */
export function DayBoard({
  people,
  date,
  onEdit,
}: {
  people: PersonDay[];
  date: LocalDate;
  onEdit: (entry: PlanRow) => void;
}) {
  const now = date === nzDate() ? nzMinutes(new Date()) : null;
  const stays = new Map(people.map((p) => [p.id, toStays(p.visits)]));
  const times = [...stays.values()].flat().flatMap((s) => [s.start, s.end ?? s.start]);
  const from = Math.floor(Math.min(6 * 60, ...times) / 60);
  const to = Math.ceil(Math.max(18 * 60, ...times.map((t) => t + 1)) / 60);
  const hours = Array.from({ length: to - from }, (_, i) => from + i);
  const at = (minutes: number) => ((minutes - from * 60) / ((to - from) * 60)) * 100;
  const span = (start: number, end: number) => ({ left: `${at(start)}%`, width: `${at(end) - at(start)}%` });

  const planSpan = (e: PlanRow) =>
    e.period === "am" ? span(from * 60, 12 * 60) : e.period === "pm" ? span(12 * 60, to * 60) : span(from * 60, to * 60);
  const stayEnd = (s: Stay) => Math.min(to * 60, s.end ?? Math.max(now ?? 0, s.start + 45));

  return (
    <section className="card flush scroll-x">
      <div className="board" style={{ "--hours": hours.length } as React.CSSProperties}>
        <div className="board-row board-head">
          <span>员工</span>
          <div className="board-axis">
            {hours.map((h) => (
              <span key={h}>{h}:00</span>
            ))}
          </div>
        </div>
        {people.map((p) => {
          const state = dayState(p, date);
          const changed = p.plan.filter((e) => e.status !== "planned");
          return (
            <div key={p.id} className="board-row">
              <div className="board-person">
                <Avatar name={p.name} />
                <div>
                  <b>{p.name}</b>
                  <Badge tone={state.tone}>{state.text}</Badge>
                </div>
              </div>
              <div className="board-lanes">
                <div className="lane">
                  {planned(p).map((e) => (
                    <button
                      key={e.id}
                      className={`plan ${siteColor(e.siteId)}`}
                      style={planSpan(e)}
                      title={[e.siteName, PERIOD_LABELS[e.period].zh, e.jobTitle, e.notes].filter(Boolean).join(" · ")}
                      onClick={() => onEdit(e)}
                    >
                      <b>{e.siteName}</b> {e.jobTitle}
                      {e.notes && `，${e.notes}`}
                    </button>
                  ))}
                  {planned(p).length === 0 && <span className="lane-empty">没有计划</span>}
                </div>
                <div className="lane actual">
                  {stays.get(p.id)!.map((s, i) => (
                    <span
                      key={i}
                      className={`stay ${siteColor(s.siteId)} ${s.end === null ? "open" : ""} ${isPlanned(p, s.siteId) ? "" : "off-plan"}`}
                      style={span(s.start, stayEnd(s))}
                      title={`${s.siteName} ${clock(s.start)} – ${s.end === null ? "还在" : clock(s.end)}`}
                    >
                      {clock(s.start)}
                      {s.end !== null && `–${clock(s.end)}`} {s.siteName}
                    </span>
                  ))}
                </div>
                {changed.length > 0 && (
                  <p className="lane-note">
                    原计划：
                    {changed.map((e) => `${e.siteName} ${e.jobTitle}（${e.status === "moved" ? "已改" : "已取消"}）`).join("，")}
                  </p>
                )}
                {now !== null && now > from * 60 && now < to * 60 && (
                  <span className="now" style={{ left: `${at(now)}%` }} aria-hidden />
                )}
              </div>
            </div>
          );
        })}
      </div>
      <footer className="board-legend">
        <span><i className="key-plan" /> 计划</span>
        <span><i className="key-actual" /> 实际在场</span>
        <span><i className="key-off" /> 计划外</span>
      </footer>
    </section>
  );
}

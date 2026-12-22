"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  NZ_TIME_ZONE,
  PERIOD_LABELS,
  addDays,
  nzDate,
  type PlanRow,
  type VisitRow,
} from "@sparkytalk/shared";
import { CommandBox } from "@/components/CommandBox";
import { ScheduleForm } from "@/components/ScheduleForm";
import { api } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { dayName, shortDate } from "@/lib/format";

const VISIT_LABEL: Record<VisitRow["type"], string> = {
  enter: "到场",
  exit: "离场",
  manual_checkin: "打卡到场",
  manual_checkout: "打卡离场",
};

function time(at: string) {
  return new Date(at).toLocaleTimeString("en-NZ", {
    timeZone: NZ_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
  });
}

const isArrival = (v: VisitRow) => v.type === "enter" || v.type === "manual_checkin";

/** Where someone is according to their latest arrival/departure of the day. */
function whereabouts(visits: VisitRow[]) {
  const last = visits.at(-1);
  if (!last) return { tone: "", text: "没有到场记录" };
  return isArrival(last)
    ? { tone: "good", text: `在 ${last.siteName}` }
    : { tone: "", text: `${time(last.at)} 离开 ${last.siteName}` };
}

/** Plan vs actual for every worker on one day (CLAUDE.md §6). */
export default function BoardPage() {
  const [date, setDate] = useState(nzDate());
  const [data, setData] = useState<{ plan: PlanRow[]; visits: VisitRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<PlanRow | "new" | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let stale = false;
    api
      .board(date)
      .then((d) => {
        if (stale) return;
        setData(d);
        setError(null);
      })
      .catch((err) => !stale && setError(errorText(err)));
    return () => {
      stale = true;
    };
  }, [date, version]);

  const people = new Map<string, { name: string; plan: PlanRow[]; visits: VisitRow[] }>();
  const add = (id: string, name: string) => {
    const entry = people.get(id) ?? { name, plan: [], visits: [] };
    people.set(id, entry);
    return entry;
  };
  for (const p of data?.plan ?? []) add(p.employeeId, p.employeeName).plan.push(p);
  for (const v of data?.visits ?? []) add(v.employeeId, v.employeeName).visits.push(v);

  return (
    <>
      <div className="row page-head">
        <h1>
          {date === nzDate() ? "今天" : shortDate(date)} <span className="muted">{dayName(date)}</span>
        </h1>
        <div className="actions">
          <button className="secondary" aria-label="前一天" onClick={() => setDate(addDays(date, -1))}>
            ‹
          </button>
          <input
            type="date"
            aria-label="日期"
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
          />
          <button className="secondary" aria-label="后一天" onClick={() => setDate(addDays(date, 1))}>
            ›
          </button>
          <button onClick={() => setEditing("new")}>+ 安排工作</button>
        </div>
      </div>
      <CommandBox onApplied={reload} />
      {error && <p className="error">{error}</p>}
      {data && people.size === 0 && (
        <p className="card muted">
          这一天还没有安排。点「安排工作」，或者到 <Link href="/schedule">排班</Link> 看整周。
        </p>
      )}
      <div className="board">
        {[...people.entries()].map(([id, person]) => {
          const plannedSites = new Set(person.plan.filter((p) => p.status === "planned").map((p) => p.siteId));
          const now = whereabouts(person.visits);
          return (
            <article key={id} className="card person">
              <div className="row">
                <h3>{person.name}</h3>
                {date <= nzDate() && <span className={`tag ${now.tone}`}>{now.text}</span>}
              </div>
              <h4>计划</h4>
              {person.plan.length === 0 && <p className="muted">没有计划</p>}
              <ul className="plain">
                {person.plan.map((p) =>
                  p.status === "planned" ? (
                    <li key={p.id}>
                      <button className={`shift ${p.period}`} onClick={() => setEditing(p)}>
                        <b>{p.siteName}</b>
                        <span>
                          {p.period !== "day" && `${PERIOD_LABELS[p.period].zh} · `}
                          {p.jobTitle}
                          {p.notes && ` · ${p.notes}`}
                        </span>
                      </button>
                    </li>
                  ) : (
                    <li key={p.id} className="struck small">
                      {p.siteName} · {p.jobTitle}（{p.status === "moved" ? "已改" : "已取消"}）
                    </li>
                  ),
                )}
              </ul>
              <h4>实际</h4>
              {person.visits.length === 0 && <p className="muted">暂无到场记录</p>}
              <ul className="plain">
                {person.visits.map((v, i) => (
                  <li key={i} className={plannedSites.has(v.siteId) ? undefined : "deviation"}>
                    {time(v.at)} {VISIT_LABEL[v.type]} {v.siteName}
                    {!plannedSites.has(v.siteId) && " · 计划外"}
                  </li>
                ))}
              </ul>
            </article>
          );
        })}
      </div>
      {editing && (
        <ScheduleForm
          draft={{ date }}
          entry={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </>
  );
}

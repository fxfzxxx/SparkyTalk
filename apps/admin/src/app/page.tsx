"use client";

import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { addDays, nzDate, type PlanRow, type VisitRow } from "@sparkytalk/shared";
import { DayBoard, dayState, wentOffPlan, type PersonDay } from "@/components/DayBoard";
import { ScheduleForm } from "@/components/ScheduleForm";
import { Empty, PageHead } from "@/components/ui";
import { api } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { useDataChanged } from "@/lib/events";
import { dayName, shortDate } from "@/lib/format";

/** Plan vs actual for every worker on one day (CLAUDE.md §6). */
export default function BoardPage() {
  const [date, setDate] = useState(nzDate());
  const [data, setData] = useState<{ plan: PlanRow[]; visits: VisitRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<PlanRow | "new" | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  useDataChanged(reload);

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

  const byId = new Map<string, PersonDay>();
  const add = (id: string, name: string) => {
    const entry = byId.get(id) ?? { id, name, plan: [], visits: [] };
    byId.set(id, entry);
    return entry;
  };
  for (const p of data?.plan ?? []) add(p.employeeId, p.employeeName).plan.push(p);
  for (const v of data?.visits ?? []) add(v.employeeId, v.employeeName).visits.push(v);
  const people = [...byId.values()];

  const active = data?.plan.filter((p) => p.status === "planned") ?? [];
  const states = people.map((p) => dayState(p, date).key);
  const count = (...keys: string[]) => states.filter((s) => keys.includes(s)).length;
  const past = date <= nzDate();
  const stats = [
    { label: "安排出工", value: new Set(active.map((p) => p.employeeId)).size, unit: "人" },
    { label: "涉及工地", value: new Set(active.map((p) => p.siteId)).size, unit: "个" },
    { label: "现在在场", value: past ? count("on-site", "off-plan") : null, unit: "人" },
    { label: "还没到场", value: past ? count("missing") : null, unit: "人", alert: true },
    { label: "去了计划外", value: past ? people.filter(wentOffPlan).length : null, unit: "人", alert: true },
  ];

  return (
    <>
      <PageHead title={date === nzDate() ? "今天" : shortDate(date)} meta={`${shortDate(date)} ${dayName(date)}`}>
        <div className="segmented">
          <button aria-label="前一天" onClick={() => setDate(addDays(date, -1))}>
            <ChevronLeft size={16} />
          </button>
          <button onClick={() => setDate(nzDate())}>今天</button>
          <button aria-label="后一天" onClick={() => setDate(addDays(date, 1))}>
            <ChevronRight size={16} />
          </button>
        </div>
        <input type="date" aria-label="日期" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        <button onClick={() => setEditing("new")}>
          <Plus size={16} /> 安排工作
        </button>
      </PageHead>
      {error && <p className="error">{error}</p>}
      {data && (
        <dl className="stats">
          {stats.map((s) => (
            <div key={s.label}>
              <dt>{s.label}</dt>
              <dd className={s.alert && s.value ? "alert" : undefined}>
                {s.value ?? "—"}
                {s.value !== null && <small>{s.unit}</small>}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {data && people.length === 0 && (
        <section className="card">
          <Empty title="这一天还没有安排">
            点右上角「安排工作」，或者到 <Link href="/schedule">排班</Link> 看整周。
          </Empty>
        </section>
      )}
      {people.length > 0 && <DayBoard people={people} date={date} onEdit={setEditing} />}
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

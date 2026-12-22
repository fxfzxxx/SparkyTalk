"use client";

import { useCallback, useEffect, useState } from "react";
import {
  PERIOD_LABELS,
  addDays,
  nzDate,
  startOfWeek,
  type EmployeeRow,
  type PlanRow,
} from "@sparkytalk/shared";
import { CommandBox } from "@/components/CommandBox";
import { ScheduleForm, type ScheduleDraft } from "@/components/ScheduleForm";
import { api } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { dayName, shortDate } from "@/lib/format";

/** Two entries clash unless one is the morning and the other the afternoon. */
function clashes(entries: PlanRow[]) {
  return entries.some((a, i) =>
    entries.slice(i + 1).some((b) => a.period === "day" || b.period === "day" || a.period === b.period),
  );
}

/** Week roster: people × days. */
export default function SchedulePage() {
  const today = nzDate();
  const [week, setWeek] = useState(startOfWeek(today));
  const [staff, setStaff] = useState<EmployeeRow[]>([]);
  const [plan, setPlan] = useState<PlanRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ draft: ScheduleDraft; entry?: PlanRow } | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    let stale = false; // ignore a slow answer for a week the user has already left
    Promise.all([api.employees(), api.scheduleRange(week, addDays(week, 6))])
      .then(([e, r]) => {
        if (stale) return;
        setStaff(e);
        setPlan(r.plan);
        setError(null);
      })
      .catch((err) => !stale && setError(errorText(err)));
    return () => {
      stale = true;
    };
  }, [week, version]);

  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  // People who left still show in weeks where they have work.
  const rows = staff.filter((p) => p.active || plan?.some((e) => e.employeeId === p.id));

  return (
    <>
      <div className="row page-head">
        <h1>排班</h1>
        <div className="actions">
          <button className="secondary" aria-label="上一周" onClick={() => setWeek(addDays(week, -7))}>
            ‹
          </button>
          <button className="secondary" onClick={() => setWeek(startOfWeek(today))}>
            本周
          </button>
          <button className="secondary" aria-label="下一周" onClick={() => setWeek(addDays(week, 7))}>
            ›
          </button>
          <span className="week-label">
            {shortDate(week)} – {shortDate(days[6]!)}
          </span>
          <button onClick={() => setEditing({ draft: { date: today > week && today <= days[6]! ? today : week } })}>
            + 安排工作
          </button>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {plan && (
        <section className="card roster-wrap">
          <table className="roster">
            <thead>
              <tr>
                <th>员工</th>
                {days.map((d) => (
                  <th key={d} className={d === today ? "today" : undefined}>
                    {dayName(d)} <span className="muted">{shortDate(d)}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <th scope="row">
                    {p.name}
                    {!p.active && <span className="muted">（已停用）</span>}
                  </th>
                  {days.map((d) => {
                    const entries = plan.filter((e) => e.employeeId === p.id && e.date === d);
                    return (
                      <td key={d} className={d === today ? "today" : undefined}>
                        {entries.map((e) => (
                          <button
                            key={e.id}
                            className={`shift ${e.period}`}
                            onClick={() => setEditing({ draft: { date: d }, entry: e })}
                          >
                            <b>{e.siteName}</b>
                            <span>
                              {e.period !== "day" && `${PERIOD_LABELS[e.period].zh} · `}
                              {e.jobTitle}
                            </span>
                          </button>
                        ))}
                        {clashes(entries) && <span className="issue">⚠ 时间重叠</span>}
                        {p.active && (
                          <button
                            className="add-shift"
                            aria-label={`给 ${p.name} 安排 ${shortDate(d)}`}
                            onClick={() => setEditing({ draft: { date: d, employeeId: p.id } })}
                          >
                            +
                          </button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <CommandBox onApplied={reload} />
      {editing && (
        <ScheduleForm
          {...editing}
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

"use client";

import { ChevronLeft, ChevronRight, Plus, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  PERIOD_LABELS,
  ROLE_LABELS,
  addDays,
  nzDate,
  startOfWeek,
  type EmployeeRow,
  type PlanRow,
} from "@sparkytalk/shared";
import { ScheduleForm, type ScheduleDraft } from "@/components/ScheduleForm";
import { Avatar, PageHead, siteColor } from "@/components/ui";
import { api } from "@/lib/api";
import { clashes } from "@/lib/attention";
import { errorText } from "@/lib/errors";
import { notifyDataChanged, useDataChanged } from "@/lib/events";
import { dayName, shortDate } from "@/lib/format";

/** Week roster: people × days. */
export default function SchedulePage() {
  const today = nzDate();
  const [week, setWeek] = useState(startOfWeek(today));
  const [staff, setStaff] = useState<EmployeeRow[]>([]);
  const [plan, setPlan] = useState<PlanRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ draft: ScheduleDraft; entry?: PlanRow } | null>(null);
  const [version, setVersion] = useState(0);
  useDataChanged(useCallback(() => setVersion((v) => v + 1), []));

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
      <PageHead title="排班">
        <button onClick={() => setEditing({ draft: { date: today > week && today <= days[6]! ? today : week } })}>
          <Plus size={16} /> 安排工作
        </button>
      </PageHead>
      {error && <p className="error">{error}</p>}
      {plan && (
        <section className="card flush">
          <header className="card-head">
            <div>
              <h2>
                {shortDate(week)} – {shortDate(days[6]!)}
              </h2>
              <p className="muted">点色块修改，点加号安排</p>
            </div>
            <div className="actions">
              <button className="round" aria-label="上一周" onClick={() => setWeek(addDays(week, -7))}>
                <ChevronLeft size={18} aria-hidden />
              </button>
              <button className="secondary" onClick={() => setWeek(startOfWeek(today))}>
                本周
              </button>
              <button className="round" aria-label="下一周" onClick={() => setWeek(addDays(week, 7))}>
                <ChevronRight size={18} aria-hidden />
              </button>
            </div>
          </header>
          <div className="scroll-x">
          <table className="roster">
            <thead>
              <tr>
                <th>员工</th>
                {days.map((d) => (
                  <th key={d} className={d === today ? "today" : undefined}>
                    {dayName(d)} <span>{shortDate(d)}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <th scope="row">
                    <span className="person-cell">
                      <Avatar name={p.name} />
                      <span>
                        {p.name}
                        <small>{p.active ? ROLE_LABELS[p.role].zh : "已停用"}</small>
                      </span>
                    </span>
                  </th>
                  {days.map((d) => {
                    const entries = plan.filter((e) => e.employeeId === p.id && e.date === d);
                    return (
                      <td key={d} className={d === today ? "today" : undefined}>
                        {entries.map((e) => (
                          <button
                            key={e.id}
                            className={`shift ${siteColor(e.siteId)}`}
                            onClick={() => setEditing({ draft: { date: d }, entry: e })}
                          >
                            <b>{e.siteName}</b>
                            <span>
                              {e.period !== "day" && <em>{PERIOD_LABELS[e.period].zh}</em>}
                              {e.jobTitle}
                            </span>
                          </button>
                        ))}
                        {clashes(entries) && <span className="clash"><TriangleAlert size={13} aria-hidden /> 时间重叠</span>}
                        {p.active && (
                          <button
                            className="add-shift"
                            aria-label={`给 ${p.name} 安排 ${shortDate(d)}`}
                            onClick={() => setEditing({ draft: { date: d, employeeId: p.id } })}
                          >
                            <Plus size={14} aria-hidden />
                          </button>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </section>
      )}
      {editing && (
        <ScheduleForm
          {...editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            notifyDataChanged();
          }}
        />
      )}
    </>
  );
}

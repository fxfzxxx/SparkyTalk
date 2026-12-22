"use client";

import { useEffect, useState } from "react";
import {
  PERIOD_LABELS,
  STAGE_LABELS,
  addDays,
  weekday,
  type EmployeeRow,
  type LocalDate,
  type PlanRow,
  type SchedulePeriod,
  type Site,
  type Stage,
} from "@sparkytalk/shared";
import { api } from "@/lib/api";
import { askConfirm } from "@/lib/confirm";
import { errorText } from "@/lib/errors";
import { dayName, shortDate } from "@/lib/format";
import { Modal } from "./Modal";

export interface ScheduleDraft {
  employeeId?: string;
  siteId?: string;
  date: LocalDate;
}

/** Schedule people by hand, or edit/cancel one planned entry. */
export function ScheduleForm({
  draft,
  entry,
  onClose,
  onSaved,
}: {
  draft: ScheduleDraft;
  entry?: PlanRow;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [staff, setStaff] = useState<EmployeeRow[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [people, setPeople] = useState<string[]>(
    entry ? [entry.employeeId] : draft.employeeId ? [draft.employeeId] : [],
  );
  const [siteId, setSiteId] = useState(entry?.siteId ?? draft.siteId ?? "");
  const [date, setDate] = useState(entry?.date ?? draft.date);
  const [days, setDays] = useState(1);
  const [period, setPeriod] = useState<SchedulePeriod>(entry?.period ?? "day");
  const [stage, setStage] = useState<Stage | "">(entry?.stage ?? "");
  // The default title is the stage name; only show it when someone wrote their own.
  const [title, setTitle] = useState(
    entry && !(entry.stage && entry.jobTitle === STAGE_LABELS[entry.stage].zh) ? entry.jobTitle : "",
  );
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.employees(), api.sites()])
      .then(([e, s]) => {
        setStaff(e.filter((x) => x.active));
        setSites(s.filter((x) => !x.archived));
        setLoaded(true);
      })
      .catch((err) => setError(errorText(err)));
  }, []);

  const dates = Array.from({ length: days }, (_, i) => addDays(date, i));

  const includesWeekend = dates.some((d) => ["Saturday", "Sunday"].includes(weekday(d)));

  async function run(fn: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onSaved();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  const save = () =>
    run(() => {
      const common = { siteId, period, stage: stage || null, title: title.trim() || null, notes: notes.trim() || null };
      return entry
        ? api.updateSchedule(entry.id, { ...common, employeeId: people[0]!, date })
        : api.createSchedule({ ...common, employeeIds: people, dates });
    });

  return (
    <Modal title={entry ? "修改安排" : "安排工作"} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {entry ? (
          <label>
            谁
            <select value={people[0] ?? ""} onChange={(e) => setPeople([e.target.value])}>
              {staff.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div role="group" aria-label="谁（可多选）">
            <span className="label">谁（可多选）</span>
            <div className="items">
              {staff.map((p) => (
                <label key={p.id} className="check">
                  <input
                    type="checkbox"
                    checked={people.includes(p.id)}
                    onChange={(e) =>
                      setPeople(e.target.checked ? [...people, p.id] : people.filter((x) => x !== p.id))
                    }
                  />
                  {p.name}
                </label>
              ))}
            </div>
          </div>
        )}
        <label>
          工地
          <select required value={siteId} onChange={(e) => setSiteId(e.target.value)}>
            <option value="">选择工地…</option>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.displayName}
              </option>
            ))}
          </select>
        </label>
        {loaded && sites.length === 0 && <p className="muted">还没有工地，先到「工地」页新建一个。</p>}
        <div className="cols">
          <label>
            日期
            <input type="date" required value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          </label>
          {!entry && (
            <label>
              连续几天
              <input
                type="number"
                min={1}
                max={14}
                value={days}
                onChange={(e) => setDays(Math.min(14, Math.max(1, Math.trunc(Number(e.target.value)) || 1)))}
              />
            </label>
          )}
          <label>
            时段
            <select value={period} onChange={(e) => setPeriod(e.target.value as SchedulePeriod)}>
              {Object.entries(PERIOD_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.zh}
                </option>
              ))}
            </select>
          </label>
        </div>
        {days > 1 && (
          <p className="muted small">
            {shortDate(dates[0]!)}（{dayName(dates[0]!)}）到 {shortDate(dates.at(-1)!)}（{dayName(dates.at(-1)!)}）{includesWeekend && "，包含周末"}
          </p>
        )}
        <label>
          阶段
          <select value={stage} onChange={(e) => setStage(e.target.value as Stage | "")}>
            <option value="">不指定</option>
            {Object.entries(STAGE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.zh}
              </option>
            ))}
          </select>
        </label>
        <label>
          干什么（可不填）
          <input value={title} maxLength={500} placeholder="如 装厨房插座" onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>
          备注（工人能看到）
          <textarea rows={2} value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
        </label>
        {error && <p className="error">{error}</p>}
        <div className="actions">
          {entry && (
            <button
              type="button"
              className="danger"
              disabled={busy}
              onClick={async () => {
                if (await askConfirm(`取消 ${entry.employeeName} ${shortDate(entry.date)} 去 ${entry.siteName} 的安排？`)) {
                  void run(() => api.cancelSchedule(entry.id));
                }
              }}
            >
              取消这个安排
            </button>
          )}
          <button type="button" className="secondary" onClick={onClose}>
            关闭
          </button>
          <button type="submit" disabled={busy || !loaded || !siteId || people.length === 0}>
            保存
          </button>
        </div>
      </form>
    </Modal>
  );
}

"use client";

import { Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  NZ_TIME_ZONE,
  STAGE_LABELS,
  type ProgressStatus,
  type Site,
  type SiteProgress,
  type Stage,
} from "@sparkytalk/shared";
import { api } from "@/lib/api";
import { askConfirm } from "@/lib/confirm";
import { errorText } from "@/lib/errors";

const STAGES = Object.keys(STAGE_LABELS) as Stage[];

interface Value {
  status: ProgressStatus;
  remainingDays: number | null;
}

/** Status picker, with the days left while something is in progress. */
function StatusPicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: Value;
  onChange: (value: Value) => void;
}) {
  const [days, setDays] = useState(value.remainingDays?.toString() ?? "");
  useEffect(() => setDays(value.remainingDays?.toString() ?? ""), [value.remainingDays]);

  function saveDays() {
    const n = days.trim() === "" ? null : Number(days);
    if (n !== null && !(n >= 0 && n <= 365)) return setDays(value.remainingDays?.toString() ?? "");
    if (n !== value.remainingDays) onChange({ status: "in_progress", remainingDays: n });
  }

  return (
    <span className="picker">
      <select
        aria-label={label}
        className={`st ${value.status}`}
        value={value.status}
        onChange={(e) => onChange({ status: e.target.value as ProgressStatus, remainingDays: null })}
      >
        <option value="not_started">未开始</option>
        <option value="in_progress">进行中</option>
        <option value="done">完成</option>
      </select>
      {value.status === "in_progress" && (
        <span className="days">
          剩
          <input
            aria-label={`${label} 剩余天数`}
            inputMode="decimal"
            value={days}
            placeholder="?"
            onChange={(e) => setDays(e.target.value)}
            onBlur={saveDays}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          />
          天
        </span>
      )}
    </span>
  );
}

/** Editable room × stage matrix, site work items and notes for one site. */
export function SiteProgressView({
  site,
  view,
  onChanged,
}: {
  site: Site;
  view: "progress" | "notes";
  onChanged: () => void;
}) {
  const [progress, setProgress] = useState<SiteProgress | null>(null);
  const [newItem, setNewItem] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .siteProgress(site.id)
      .then(setProgress)
      .catch((err) => setError(errorText(err)));
  }, [site.id]);
  useEffect(load, [load]);

  /** Runs a change, then reloads from the server whether or not it worked. */
  async function run(fn: () => Promise<unknown>, reload: () => void) {
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorText(err));
    }
    reload();
  }

  const cell = (roomId: string, stage: Stage): Value =>
    progress?.rooms.find((r) => r.roomId === roomId && r.stage === stage) ?? {
      status: "not_started",
      remainingDays: null,
    };

  function setCells(roomIds: string[], stage: Stage, value: Value) {
    const updates = roomIds.map((roomId) => ({ roomId, stage, ...value }));
    // Show it straight away; the reload afterwards corrects it if saving failed.
    setProgress(
      (p) =>
        p && {
          ...p,
          rooms: [...p.rooms.filter((r) => !(r.stage === stage && roomIds.includes(r.roomId))), ...updates],
        },
    );
    void run(
      () => api.setRoomProgress(site.id, { updates }),
      () => {
        load();
        onChanged(); // the site's overall percentage
      },
    );
  }

  const rooms = site.levels.flatMap((l) => l.rooms);

  if (!progress) return error ? <p className="error">{error}</p> : null;

  if (view === "notes") {
    return (
      <div className="progress">
        {error && <p className="error">{error}</p>}
      <form
        className="inline"
        onSubmit={(e) => {
          e.preventDefault();
          const text = note.trim();
          if (!text) return;
          void run(async () => {
            await api.addSiteNote(site.id, text);
            setNote("");
          }, load);
        }}
      >
        <input
          aria-label="加备注"
          value={note}
          maxLength={2000}
          placeholder="如 材料没到、等 inspector"
          onChange={(e) => setNote(e.target.value)}
        />
        <button type="submit" disabled={!note.trim()}>
          添加
        </button>
      </form>
      <ul className="notes">
        {progress.notes.map((n) => (
          <li key={n.id}>
            <p>{n.note}</p>
            <span className="muted">
              {n.createdByName}，
              {new Date(n.createdAt).toLocaleString("zh-CN", {
                timeZone: NZ_TIME_ZONE,
                month: "numeric",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          </li>
        ))}
      </ul>
      </div>
    );
  }

  return (
    <div className="progress">
      {error && <p className="error">{error}</p>}
      {rooms.length > 0 && (
        <ol className="path" aria-label="各阶段完成情况">
          {STAGES.map((s) => {
            const done = rooms.filter((r) => cell(r.id, s).status === "done").length;
            const started = done > 0 || rooms.some((r) => cell(r.id, s).status === "in_progress");
            return (
              <li key={s} className={done === rooms.length ? "done" : started ? "active" : ""}>
                <b>{STAGE_LABELS[s].zh}</b>
                <span>
                  {done}/{rooms.length} 间
                </span>
              </li>
            );
          })}
        </ol>
      )}
      {site.levels.some((l) => l.rooms.length) ? (
        <div className="scroll-x">
          <table className="matrix">
            <thead>
              <tr>
                <th>房间</th>
                {STAGES.map((s) => (
                  <th key={s}>{STAGE_LABELS[s].zh}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {site.levels.map((l) => [
                <tr key={l.id} className="level-row">
                  <td>{l.name}</td>
                  {STAGES.map((s) => {
                    const done = l.rooms.filter((r) => cell(r.id, s).status === "done").length;
                    return (
                      <td key={s}>
                        {l.rooms.length > 0 && (
                          <select
                            aria-label={`${l.name} 整层 ${STAGE_LABELS[s].zh}`}
                            value=""
                            onChange={(e) =>
                              setCells(
                                l.rooms.map((r) => r.id),
                                s,
                                { status: e.target.value as ProgressStatus, remainingDays: null },
                              )
                            }
                          >
                            <option value="" disabled>
                              {done}/{l.rooms.length} 完成
                            </option>
                            <option value="not_started">整层：未开始</option>
                            <option value="in_progress">整层：进行中</option>
                            <option value="done">整层：完成</option>
                          </select>
                        )}
                      </td>
                    );
                  })}
                </tr>,
                ...l.rooms.map((r) => (
                  <tr key={r.id}>
                    <td>{r.name}</td>
                    {STAGES.map((s) => (
                      <td key={s}>
                        <StatusPicker
                          label={`${r.name} ${STAGE_LABELS[s].zh}`}
                          value={cell(r.id, s)}
                          onChange={(v) => setCells([r.id], s, v)}
                        />
                      </td>
                    ))}
                  </tr>
                )),
              ])}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">还没有房间，点「编辑」添加楼层和房间。</p>
      )}

      <h3>工作项</h3>
      <table className="list compact">
        <tbody>
          {site.items.map((i) => (
            <tr key={i.id}>
              <td>
                {i.name}
                {i.aliases.length > 0 && <small>{i.aliases.slice(0, 3).join("、")}</small>}
              </td>
              <td>
                <StatusPicker
                  label={i.name}
                  value={i}
                  onChange={(v) => void run(() => api.setSiteItemStatus(site.id, i.id, v), onChanged)}
                />
              </td>
              <td className="cell-actions">
                <button
                  className="icon"
                  aria-label={`删除 ${i.name}`}
                  onClick={async () => {
                    if (await askConfirm(`删除工作项「${i.name}」？`)) void run(() => api.deleteSiteItem(site.id, i.id), onChanged);
                  }}
                >
                  <Trash2 size={15} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
        <form
          className="add-row"
          onSubmit={(e) => {
            e.preventDefault();
            const name = newItem.trim();
            if (!name) return;
            setNewItem("");
            void run(() => api.addSiteItem(site.id, { name }), onChanged);
          }}
        >
          <input
            aria-label="加工作项"
            value={newItem}
            placeholder="添加工作项，如 EV 充电桩"
            onChange={(e) => setNewItem(e.target.value)}
          />
          <button type="submit" className="secondary" disabled={!newItem.trim()}>
            添加
          </button>
        </form>
    </div>
  );
}

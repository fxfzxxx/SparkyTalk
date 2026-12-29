"use client";

import { useEffect, useState } from "react";
import { errorText, nzDate, quantityText, shortDate, type CountTask, type Inventory } from "@sparkytalk/shared";
import { api } from "@/lib/api";
import { dateTime } from "@/lib/format";
import { Modal } from "./Modal";
import { useOverview } from "./Overview";
import { Badge, Empty } from "./ui";

export type CountTarget = { placeId: string | null; siteId: string | null };

/** Ask people to count vans, the warehouse or sites; it shows up on their phones. */
export function CountTaskForm({
  inventory,
  target,
  onClose,
  onSaved,
}: {
  inventory: Inventory;
  target?: CountTarget;
  onClose: () => void;
  onSaved: () => void;
}) {
  const overview = useOverview();
  const staff = overview?.staff.filter((p) => p.active) ?? [];
  const today = nzDate();
  const [picked, setPicked] = useState<Set<string>>(new Set(target ? [target.placeId ?? target.siteId!] : []));
  const [who, setWho] = useState<Record<string, string>>({});
  const [due, setDue] = useState(today);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Who is at a site today is the obvious person to count there.
  const [atSite, setAtSite] = useState<Record<string, string>>({});
  useEffect(() => {
    api
      .board()
      .then(({ plan }) => setAtSite(Object.fromEntries(plan.filter((p) => p.status === "planned").map((p) => [p.siteId, p.employeeId]))))
      .catch(() => undefined);
  }, []);

  const withStock = new Set(inventory.sites.map((s) => s.siteId));
  type Target = { id: string; name: string; placeId: string | null; siteId: string | null; suggested: string | null };
  const groups: { title: string; rows: Target[] }[] = [
    {
      title: "仓库和工具车",
      rows: inventory.places.filter((p) => p.active).map((p) => ({ id: p.id, name: p.name, placeId: p.id, siteId: null, suggested: p.employeeId })),
    },
    {
      title: "工地",
      rows: (overview?.sites ?? [])
        .filter((s) => !s.archived)
        .sort((a, b) => Number(withStock.has(b.id)) - Number(withStock.has(a.id)))
        .map((s) => ({ id: s.id, name: s.displayName, placeId: null, siteId: s.id, suggested: atSite[s.id] ?? null })),
    },
  ];
  const personFor = (row: { id: string; suggested: string | null }) =>
    who[row.id] ?? (staff.some((p) => p.id === row.suggested) ? row.suggested! : "");
  const targets = groups
    .flatMap((g) => g.rows)
    .filter((r) => picked.has(r.id))
    .map((r) => ({ placeId: r.placeId, siteId: r.siteId, assigneeId: personFor(r) }));
  const missing = targets.some((t) => !t.assigneeId);
  // People without a login never see the task.
  const noLogin = staff.filter((p) => !p.username && targets.some((t) => t.assigneeId === p.id)).map((p) => p.name);

  function toggle(id: string) {
    const next = new Set(picked);
    if (!next.delete(id)) next.add(id);
    setPicked(next);
  }

  return (
    <Modal title="让员工盘点" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          api.createCountTasks({ targets, due, note: note.trim() || undefined }).then(onSaved, (err) => {
            setError(errorText(err));
            setBusy(false);
          });
        }}
      >
        <p className="muted">勾选要点的地方。员工打开手机就能看到，点完库存自动更新。</p>
        {groups.map((g) => (
          <fieldset key={g.title} className="count-targets">
            <legend>{g.title}</legend>
            {g.rows.map((r) => (
              <div key={r.id}>
                <label className="check">
                  <input type="checkbox" checked={picked.has(r.id)} onChange={() => toggle(r.id)} />
                  {r.name}
                </label>
                {picked.has(r.id) && (
                  <select aria-label={`谁去点 ${r.name}`} value={personFor(r)} onChange={(e) => setWho({ ...who, [r.id]: e.target.value })}>
                    <option value="" disabled>
                      选谁去点
                    </option>
                    {staff.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            ))}
          </fieldset>
        ))}
        <div className="cols">
          <label>
            哪天前点完
            <input type="date" required min={today} value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
          <label>
            备注（可不填）
            <input value={note} maxLength={200} placeholder="如 明天要进货" onChange={(e) => setNote(e.target.value)} />
          </label>
        </div>
        {noLogin.length > 0 && <p className="warn-text">{noLogin.join("、")} 还没开通登录，手机上看不到。去“员工”页开通。</p>}
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" className="secondary" onClick={onClose}>
            取消
          </button>
          <button type="submit" disabled={busy || !targets.length || missing || !due}>
            {targets.length ? `发出 ${targets.length} 个任务` : "发出"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function TaskDetail({ task: t, onClose, onCancelled }: { task: CountTask; onClose: () => void; onCancelled: () => void }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal title={`盘点 ${t.where}`} onClose={onClose}>
      <div className="detail">
        <p className="muted">
          {t.doneAt ? `${t.doneByName} 在 ${dateTime(t.doneAt)} 点完` : `${t.assigneeName}，${shortDate(t.due)}前点完`}
          {t.note && `。备注：${t.note}`}
        </p>
        {error && <p className="error">{error}</p>}
        {t.result && (
          <section>
            <h3>点出来的数量</h3>
            {t.result.length === 0 && <Empty title="这里没有材料" />}
            {t.result.map((r) => {
              const diff = r.expected === null ? null : Math.round((r.counted - r.expected) * 100) / 100;
              return (
                <div key={`${r.name} ${r.unit}`} className="detail-row">
                  {r.name}
                  <span className="count-result">
                    {diff !== null && diff !== 0 && <Badge tone="warn">{diff < 0 ? `少了 ${-diff}` : `多了 ${diff}`}</Badge>}
                    {diff === null && <Badge>第一次记</Badge>}
                    <b>{quantityText({ quantity: r.counted, unit: r.unit })}</b>
                  </span>
                </div>
              );
            })}
            {t.siteId && <p className="muted small">工地上少了的，就是用掉的，会算进总结的用量。</p>}
          </section>
        )}
        {!t.doneAt && (
          <button
            className="secondary"
            onClick={() => api.cancelCountTask(t.id).then(onCancelled, (err) => setError(errorText(err)))}
          >
            取消这个任务
          </button>
        )}
      </div>
    </Modal>
  );
}

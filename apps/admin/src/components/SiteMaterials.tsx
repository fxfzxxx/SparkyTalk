"use client";

import { ClipboardCheck, PackagePlus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  MOVE_LABELS,
  NZ_TIME_ZONE,
  errorText,
  materialStock,
  quantityText,
  type MaterialRecord,
} from "@sparkytalk/shared";
import { api } from "@/lib/api";
import { askConfirm } from "@/lib/confirm";
import { MaterialForm } from "./MaterialForm";
import { Avatar, Badge, Empty } from "./ui";

const when = (at: string) =>
  new Date(at).toLocaleString("zh-CN", { timeZone: NZ_TIME_ZONE, month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** What was brought to a site, what is left and what that means was used. */
export function SiteMaterials({ siteId, onChanged }: { siteId: string; onChanged: () => void }) {
  const [records, setRecords] = useState<MaterialRecord[] | null>(null);
  const [form, setForm] = useState<"brought" | "left" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .siteMaterials(siteId)
      .then(setRecords)
      .catch((err) => setError(errorText(err)));
  }, [siteId]);
  useEffect(load, [load]);

  async function remove(r: MaterialRecord) {
    if (!(await askConfirm(`删除 ${r.employeeName} 的这条材料记录？`))) return;
    try {
      await api.deleteMaterialRecord(siteId, r.id);
      onChanged();
    } catch (err) {
      setError(errorText(err));
    }
    load();
  }

  if (!records) return error ? <p className="error">{error}</p> : null;
  const { stock } = materialStock(records);

  return (
    <div className="progress">
      {error && <p className="error">{error}</p>}
      <div className="actions start">
        <button className="secondary" onClick={() => setForm("brought")}>
          <PackagePlus size={16} aria-hidden /> 记带来的
        </button>
        <button className="secondary" disabled={!stock.some((s) => s.onSite > 0)} onClick={() => setForm("left")}>
          <ClipboardCheck size={16} aria-hidden /> 记剩余
        </button>
      </div>
      {stock.length === 0 ? (
        <Empty title="还没有材料记录">工人到场时在手机上记带来的材料，收工时记剩下的，用了多少会自动算出来。</Empty>
      ) : (
        <>
          <div className="scroll-x">
            <table className="list numbers">
              <thead>
                <tr>
                  <th>材料</th>
                  <th>带来</th>
                  <th>用了</th>
                  <th>带走</th>
                  <th>还在工地</th>
                </tr>
              </thead>
              <tbody>
                {stock.map((s) => (
                  <tr key={`${s.name} ${s.unit}`}>
                    <td>
                      {s.name}
                      <small>{s.unit}</small>
                    </td>
                    <td>{s.brought}</td>
                    <td>
                      {s.used < 0 ? <Badge tone="warn">剩的比带来的多 {-s.used}</Badge> : <b>{s.used || "—"}</b>}
                    </td>
                    <td>{s.takenBack || "—"}</td>
                    <td>{s.uncountedSince ? <Badge tone="warn">还没记剩余</Badge> : s.onSite}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>记录</h3>
          <ul className="notes records">
            {records.map((r) => (
              <li key={r.id}>
                <Avatar name={r.employeeName} />
                <div>
                  <p>
                    <b>{MOVE_LABELS[r.move]}</b>：{r.lines.map((l) => `${l.name} ${quantityText(l)}`).join("、")}
                  </p>
                  <span className="muted">
                    {r.employeeName}，{when(r.at)}
                  </span>
                </div>
                <button className="icon" aria-label={`删除 ${r.employeeName} 的材料记录`} onClick={() => void remove(r)}>
                  <Trash2 size={15} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {form && (
        <MaterialForm
          siteId={siteId}
          kind={form}
          stock={stock}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            load();
            onChanged();
          }}
        />
      )}
    </div>
  );
}

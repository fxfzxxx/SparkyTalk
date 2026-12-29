"use client";

import { Plus } from "lucide-react";
import { useEffect, useState } from "react";
import {
  MATERIAL_UNITS,
  errorText,
  nzDate,
  nzTime,
  type EmployeeRow,
  type Material,
  type MaterialStock,
  type RecordMaterialsInput,
} from "@sparkytalk/shared";
import { api } from "@/lib/api";
import { useMe } from "./AuthShell";
import { Modal } from "./Modal";

type Row = { key: string; materialId: string | null; name: string; unit: string; expected?: number };

/** The office records what someone brought to a site, or what is left there. */
export function MaterialForm({
  siteId,
  kind,
  stock,
  onClose,
  onSaved,
}: {
  siteId: string;
  kind: "brought" | "left";
  stock: MaterialStock[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const me = useMe();
  const today = nzDate();
  const [staff, setStaff] = useState<EmployeeRow[]>([]);
  const [rows, setRows] = useState<Row[]>(() =>
    kind === "left"
      ? stock.filter((s) => s.onSite > 0).map((s) => ({ key: `${s.name} ${s.unit}`, materialId: null, name: s.name, unit: s.unit, expected: s.onSite }))
      : [],
  );
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [who, setWho] = useState(me.id);
  const [date, setDate] = useState(today);
  const [takenBack, setTakenBack] = useState(false);
  const [fromStock, setFromStock] = useState(true);
  const [extra, setExtra] = useState({ name: "", unit: MATERIAL_UNITS[0]! });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.employees(), api.materials()])
      .then(([people, list]: [EmployeeRow[], Material[]]) => {
        setStaff(people.filter((p) => p.active));
        if (kind === "brought") {
          setRows(list.filter((m) => m.active).map((m) => ({ key: `${m.name} ${m.unit}`, materialId: m.id, name: m.name, unit: m.unit })));
        }
      })
      .catch((err) => setError(errorText(err)));
  }, [kind]);

  const lines = rows.flatMap(({ key, materialId, name, unit }) => {
    const text = amounts[key]?.trim();
    const quantity = Number(text);
    // Zero is worth recording when counting ("used up"), not when bringing.
    return text && quantity >= 0 && (kind === "left" || quantity > 0) ? [{ materialId, name, unit, quantity }] : [];
  });
  const invalid = rows.some(({ key }) => amounts[key]?.trim() && !(Number(amounts[key]) >= 0));

  function addExtra() {
    const name = extra.name.trim();
    if (!name) return;
    const key = `${name} ${extra.unit}`;
    if (!rows.some((r) => r.key === key)) setRows([...rows, { key, materialId: null, name, unit: extra.unit }]);
    setExtra({ ...extra, name: "" });
  }

  async function save() {
    setBusy(true);
    setError(null);
    const move: RecordMaterialsInput["move"] = kind === "brought" ? "brought" : takenBack ? "taken_back" : "left_on_site";
    // An earlier day has no exact time: brought in the morning, counted at the end of the day.
    const at = date === today ? new Date() : nzTime(date, kind === "brought" ? "07:00" : "18:00");
    try {
      await api.recordMaterials(siteId, { move, fromStock, at: at.toISOString(), employeeId: who, lines });
      onSaved();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <Modal title={kind === "brought" ? "记录带来的材料" : "记录剩余材料"} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="cols">
          <label>
            {kind === "brought" ? "谁带来的" : "谁清点的"}
            <select value={who} onChange={(e) => setWho(e.target.value)}>
              {staff.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            日期
            <input type="date" required max={today} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
        </div>
        {kind === "brought" && (
          <label>
            从哪来的
            <select value={fromStock ? "stock" : "bought"} onChange={(e) => setFromStock(e.target.value === "stock")}>
              <option value="stock">库存里拿的，会从库存扣掉</option>
              <option value="bought">新买的，直接送到工地，不动库存</option>
            </select>
          </label>
        )}
        {kind === "left" && (
          <p className="muted">填现在还剩多少，用掉的会自动算出来。用完了填 0，没清点的留空。</p>
        )}
        <ul className="amounts">
          {rows.map((r) => (
            <li key={r.key}>
              <label htmlFor={`amount-${r.key}`}>
                {r.name}
                {r.expected !== undefined && (
                  <small>
                    记录里有 {r.expected} {r.unit}
                  </small>
                )}
              </label>
              <input
                id={`amount-${r.key}`}
                inputMode="decimal"
                placeholder={kind === "left" ? "剩" : "0"}
                value={amounts[r.key] ?? ""}
                onChange={(e) => setAmounts({ ...amounts, [r.key]: e.target.value })}
              />
              <span className="muted">{r.unit}</span>
            </li>
          ))}
        </ul>
        {kind === "brought" ? (
          <div className="add-row">
            <input
              aria-label="清单里没有的材料"
              value={extra.name}
              maxLength={100}
              placeholder="清单里没有的材料"
              onChange={(e) => setExtra({ ...extra, name: e.target.value })}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                addExtra();
              }}
            />
            <UnitSelect value={extra.unit} onChange={(unit) => setExtra({ ...extra, unit })} />
            <button type="button" className="secondary" disabled={!extra.name.trim()} onClick={addExtra}>
              <Plus size={16} aria-hidden /> 加入
            </button>
          </div>
        ) : (
          <label>
            剩下的材料
            <select value={takenBack ? "back" : "stay"} onChange={(e) => setTakenBack(e.target.value === "back")}>
              <option value="stay">留在工地，下次接着用</option>
              <option value="back">带走了，放回库存</option>
            </select>
          </label>
        )}
        {invalid && <p className="error">数量只能填数字</p>}
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" className="secondary" onClick={onClose}>
            取消
          </button>
          <button type="submit" disabled={busy || invalid || !lines.length || !date}>
            {lines.length ? `保存 ${lines.length} 种` : "保存"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function UnitSelect({ value, onChange }: { value: string; onChange: (unit: string) => void }) {
  return (
    <select className="unit" aria-label="单位" value={value} onChange={(e) => onChange(e.target.value)}>
      {MATERIAL_UNITS.map((u) => (
        <option key={u}>{u}</option>
      ))}
    </select>
  );
}

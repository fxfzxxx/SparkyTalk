"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { MATERIAL_UNITS, errorText, quantityText, type InventoryItem, type StockChangeKind } from "@sparkytalk/shared";
import { api } from "@/lib/api";
import { UnitSelect } from "./MaterialForm";
import { Modal } from "./Modal";

type Row = { key: string; materialId: string | null; name: string; unit: string; quantity: number | null };

/** A delivery ("in") or a count of what is in store. */
export function StockForm({
  kind,
  items,
  onClose,
  onSaved,
}: {
  kind: StockChangeKind;
  items: InventoryItem[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [added, setAdded] = useState<Row[]>([]);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [extra, setExtra] = useState({ name: "", unit: MATERIAL_UNITS[0]! });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const keyOf = (m: { name: string; unit: string }) => `${m.name.toLowerCase()} ${m.unit}`;
  // New ones on top, right below where they were typed.
  const rows: Row[] = [...added, ...items.map((m) => ({ key: keyOf(m), materialId: m.id, name: m.name, unit: m.unit, quantity: m.quantity }))];
  const lines = rows.flatMap(({ key, materialId, name, unit }) => {
    const text = amounts[key]?.trim();
    const quantity = Number(text);
    // Zero is worth recording when counting, not for a delivery.
    return text && quantity >= 0 && (kind === "count" || quantity > 0) ? [{ materialId, name, unit, quantity }] : [];
  });
  const invalid = rows.some(({ key }) => amounts[key]?.trim() && !(Number(amounts[key]) >= 0));

  function addExtra() {
    const name = extra.name.trim();
    if (!name) return;
    const row = { key: keyOf({ name, unit: extra.unit }), materialId: null, name, unit: extra.unit, quantity: null };
    if (!rows.some((r) => r.key === row.key)) setAdded([row, ...added]);
    setExtra({ ...extra, name: "" });
    setTimeout(() => document.getElementById(`stock-${row.key}`)?.focus());
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api.recordStock({ kind, note: note.trim() || undefined, lines });
      onSaved();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <Modal title={kind === "in" ? "进货" : "盘点"} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <p className="muted">
          {kind === "in" ? "填这次买了多少，会加到库存里。" : "数一下现在实际有多少，库存会改成这个数。没数的留空。放在工地的不用算。"}
        </p>
        <div className="add-row">
          <input
            aria-label="新材料"
            value={extra.name}
            maxLength={100}
            placeholder="下面没有的材料，写名字加入"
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
        <ul className="amounts">
          {rows.map((r) => (
            <li key={r.key}>
              <label htmlFor={`stock-${r.key}`}>
                {r.name}
                <small>{r.quantity === null ? "还没盘点" : `库存 ${quantityText({ quantity: r.quantity, unit: r.unit })}`}</small>
              </label>
              <input
                id={`stock-${r.key}`}
                inputMode="decimal"
                placeholder={kind === "in" ? "买了" : "实际"}
                value={amounts[r.key] ?? ""}
                onChange={(e) => setAmounts({ ...amounts, [r.key]: e.target.value })}
              />
              <span className="muted">{r.unit}</span>
            </li>
          ))}
        </ul>
        <label>
          备注（可不填）
          <input value={note} maxLength={200} placeholder={kind === "in" ? "如 在哪买的、单号" : "如 仓库和面包车一起数的"} onChange={(e) => setNote(e.target.value)} />
        </label>
        {invalid && <p className="error">数量只能填数字</p>}
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" className="secondary" onClick={onClose}>
            取消
          </button>
          <button type="submit" disabled={busy || invalid || !lines.length}>
            {lines.length ? `保存 ${lines.length} 种` : "保存"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

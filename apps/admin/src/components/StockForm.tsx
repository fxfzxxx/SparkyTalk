"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { MATERIAL_UNITS, defaultPlace, errorText, quantityText, type Inventory } from "@sparkytalk/shared";
import { api } from "@/lib/api";
import { UnitSelect } from "./MaterialForm";
import { Modal } from "./Modal";

type Row = { key: string; materialId: string | null; name: string; unit: string; quantity: number | null };

export type StockFormKind = "in" | "count" | "move";
const TEXT: Record<StockFormKind, { title: string; hint: string; amount: string; note: string }> = {
  in: { title: "进货", hint: "填这次买了多少，会加到库存里。", amount: "买了", note: "如 在哪买的、单号" },
  count: { title: "盘点", hint: "填现在实际有多少，库存会改成这个数。没数的留空。", amount: "实际", note: "" },
  move: { title: "搬运", hint: "从一个地方搬到另一个地方，总数不变。", amount: "搬了", note: "" },
};

/** A delivery ("in"), a count, or a move between the warehouse and vans. */
export function StockForm({
  kind,
  placeId,
  inventory: { items, places },
  onClose,
  onSaved,
}: {
  kind: StockFormKind;
  /** The van or warehouse it is about; for a move into a van, where it goes. */
  placeId?: string;
  inventory: Inventory;
  onClose: () => void;
  onSaved: () => void;
}) {
  const active = places.filter((p) => p.active);
  const warehouse = defaultPlace(places)?.id ?? "";
  const van = active.find((p) => p.kind === "van")?.id ?? "";
  const intoVan = kind === "move" && placeId && placeId !== warehouse;
  const [to, setTo] = useState(kind !== "move" ? (placeId ?? warehouse) : intoVan ? placeId : van);
  const [from, setFrom] = useState(warehouse);
  const here = kind === "move" ? from : to;
  const [added, setAdded] = useState<Row[]>([]);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [extra, setExtra] = useState({ name: "", unit: MATERIAL_UNITS[0]! });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const keyOf = (m: { name: string; unit: string }) => `${m.name.toLowerCase()} ${m.unit}`;
  // New ones on top, right below where they were typed.
  const rows: Row[] = [
    ...added,
    ...items
      .filter((m) => m.active)
      .map((m) => ({ key: keyOf(m), materialId: m.id, name: m.name, unit: m.unit, quantity: m.places.find((p) => p.placeId === here)?.quantity ?? null }))
      .filter((m) => kind !== "move" || (m.quantity ?? 0) > 0)
      // What is known to be here comes first.
      .sort((a, b) => Number(b.quantity !== null) - Number(a.quantity !== null)),
  ];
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
      await api.recordStock({ kind: kind === "count" ? "count" : "in", placeId: to, fromPlaceId: kind === "move" ? from : undefined, note: note.trim() || undefined, lines });
      onSaved();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <Modal title={TEXT[kind].title} onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <p className="muted">{TEXT[kind].hint}</p>
        <div className="cols">
          {kind === "move" && <PlaceSelect label="从哪里" value={from} places={active} onChange={setFrom} />}
          <PlaceSelect label={kind === "count" ? "点的是哪里" : "放到哪里"} value={to} places={active} onChange={setTo} />
        </div>
        {kind === "move" && active.length < 2 && <p className="warn-text">还没有工具车。先在“放在哪”里加一辆。</p>}
        {kind === "move" && active.length > 1 && !rows.length && <p className="muted">账面上这里没有材料，先盘点或进货。</p>}
        {kind !== "move" && <div className="add-row">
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
        </div>}
        <ul className="amounts">
          {rows.map((r) => (
            <li key={r.key}>
              <label htmlFor={`stock-${r.key}`}>
                {r.name}
                <small>{r.quantity === null ? "这里还没有记录" : `账面 ${quantityText({ quantity: r.quantity, unit: r.unit })}`}</small>
              </label>
              <input
                id={`stock-${r.key}`}
                inputMode="decimal"
                placeholder={TEXT[kind].amount}
                value={amounts[r.key] ?? ""}
                onChange={(e) => setAmounts({ ...amounts, [r.key]: e.target.value })}
              />
              <span className="muted">{r.unit}</span>
            </li>
          ))}
        </ul>
        <label>
          备注（可不填）
          <input value={note} maxLength={200} placeholder={TEXT[kind].note} onChange={(e) => setNote(e.target.value)} />
        </label>
        {invalid && <p className="error">数量只能填数字</p>}
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" className="secondary" onClick={onClose}>
            取消
          </button>
          <button type="submit" disabled={busy || invalid || !lines.length || !to || (kind === "move" && from === to)}>
            {lines.length ? `保存 ${lines.length} 种` : "保存"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function PlaceSelect({
  label,
  value,
  places,
  onChange,
}: {
  label: string;
  value: string;
  places: { id: string; name: string }[];
  onChange: (id: string) => void;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {places.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </label>
  );
}

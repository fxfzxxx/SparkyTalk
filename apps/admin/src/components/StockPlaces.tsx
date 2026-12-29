"use client";

import { ClipboardCheck, ClipboardList, Truck } from "lucide-react";
import { useState } from "react";
import { errorText, quantityText, type InventoryItem, type StockPlace } from "@sparkytalk/shared";
import { api } from "@/lib/api";
import { notifyDataChanged } from "@/lib/events";
import { Modal } from "./Modal";
import { useOverview } from "./Overview";
import type { StockFormKind } from "./StockForm";
import { Badge, Empty } from "./ui";

/** What is in the warehouse or a van. */
export function PlaceDetail({
  place,
  items,
  onClose,
  onForm,
  onAsk,
}: {
  place: StockPlace;
  items: InventoryItem[];
  onClose: () => void;
  onForm: (kind: StockFormKind) => void;
  onAsk: () => void;
}) {
  const here = items.flatMap((m) => {
    const found = m.places.find((p) => p.placeId === place.id);
    return found?.quantity ? [{ id: m.id, name: m.name, unit: m.unit, quantity: found.quantity }] : [];
  });
  return (
    <Modal title={place.name} onClose={onClose}>
      <div className="detail">
        <div className="actions start">
          <button onClick={onAsk}>
            <ClipboardList size={16} aria-hidden /> 让员工盘点
          </button>
          <button className="secondary" onClick={() => onForm("count")}>
            <ClipboardCheck size={16} aria-hidden /> 我来填
          </button>
          <button className="secondary" onClick={() => onForm("move")}>
            <Truck size={16} aria-hidden /> {place.kind === "van" ? "装车" : "搬到车上"}
          </button>
        </div>
        <section>
          <h3>现在有</h3>
          {here.length === 0 && <Empty title="还不知道这里有什么">让员工盘点一次就有了</Empty>}
          {here.map((m) => (
            <div key={m.id} className="detail-row">
              {m.name}
              {m.quantity < 0 ? <Badge tone="bad">少记了 {quantityText({ ...m, quantity: -m.quantity })}，要盘点</Badge> : <b>{quantityText(m)}</b>}
            </div>
          ))}
        </section>
        {place.kind === "van" && <VanSettings key={place.id} place={place} empty={here.length === 0} onClose={onClose} />}
      </div>
    </Modal>
  );
}

function VanFields({ name, employeeId, onChange }: { name: string; employeeId: string; onChange: (v: { name: string; employeeId: string }) => void }) {
  const staff = useOverview()?.staff.filter((p) => p.active) ?? [];
  return (
    <div className="cols">
      <label>
        叫什么
        <input value={name} maxLength={60} placeholder="如 小张的车" onChange={(e) => onChange({ name: e.target.value, employeeId })} />
      </label>
      <label>
        谁在开
        <select value={employeeId} onChange={(e) => onChange({ name, employeeId: e.target.value })}>
          <option value="">没有固定的人</option>
          {staff.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

function VanSettings({ place, empty, onClose }: { place: StockPlace; empty: boolean; onClose: () => void }) {
  const [van, setVan] = useState({ name: place.name, employeeId: place.employeeId ?? "" });
  const [error, setError] = useState<string | null>(null);
  const changed = van.name.trim() !== place.name || van.employeeId !== (place.employeeId ?? "");
  const save = (change: Parameters<typeof api.updateStockPlace>[1]) =>
    api.updateStockPlace(place.id, change).then(notifyDataChanged, (err) => {
      setError(errorText(err));
      throw err;
    });
  return (
    <section>
      <h3>这辆车</h3>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save({ name: van.name.trim(), employeeId: van.employeeId || null }).catch(() => undefined);
        }}
      >
        <VanFields {...van} onChange={setVan} />
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" className="secondary" disabled={!empty} onClick={() => void save({ active: false }).then(onClose, () => undefined)}>
            不用这辆车了
          </button>
          <button type="submit" disabled={!changed || !van.name.trim()}>
            保存
          </button>
        </div>
        {!empty && <p className="muted small">车上还有材料，先搬走或盘点成 0，才能停用这辆车。</p>}
      </form>
    </section>
  );
}

export function VanForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [van, setVan] = useState({ name: "", employeeId: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal title="加一辆工具车" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          api.createVan({ name: van.name.trim(), employeeId: van.employeeId || null }).then(onSaved, (err) => {
            setError(errorText(err));
            setBusy(false);
          });
        }}
      >
        <VanFields {...van} onChange={setVan} />
        <p className="muted">指定了谁在开，这个人在手机上记带去工地的材料时，就默认从这辆车上扣。</p>
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" className="secondary" onClick={onClose}>
            取消
          </button>
          <button type="submit" disabled={busy || !van.name.trim()}>
            保存
          </button>
        </div>
      </form>
    </Modal>
  );
}

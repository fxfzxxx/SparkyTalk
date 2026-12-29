"use client";

import { Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  errorText,
  quantityText,
  stockState,
  type Inventory,
  type InventoryDetail,
  type InventoryItem,
  type StockEntry,
} from "@sparkytalk/shared";
import { api } from "@/lib/api";
import { askConfirm } from "@/lib/confirm";
import { notifyDataChanged } from "@/lib/events";
import { dateTime } from "@/lib/format";
import { Modal } from "./Modal";
import { Badge, siteColor } from "./ui";

export function StockBadge({ item }: { item: InventoryItem }) {
  if (!item.active) return <Badge>已停用</Badge>;
  switch (stockState(item)) {
    case "unknown":
      return <Badge>还没盘点</Badge>;
    case "off":
      return <Badge tone="bad">数量不对，要盘点</Badge>;
    case "restock":
      return item.quantity === 0 ? <Badge tone="bad">没有了</Badge> : <Badge tone="warn">该补货</Badge>;
    case "unset":
      return <span className="muted">没设补货提醒</span>;
    case "ok":
      return <Badge tone="good">够用</Badge>;
  }
}

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/** One material: where it is, when to buy more, and everything that changed it. */
export function ItemDetail({ id, inventory, onClose }: { id: string; inventory: Inventory; onClose: () => void }) {
  const [item, setItem] = useState<InventoryDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .inventoryItem(id)
      .then(setItem)
      .catch((err) => setError(errorText(err)));
  }, [id]);
  useEffect(load, [load]);

  async function run(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(errorText(err));
      return false;
    }
    load();
    notifyDataChanged();
    return true;
  }

  if (!item) return error ? <Modal title="材料" onClose={onClose}><p className="error">{error}</p></Modal> : null;
  const text = (quantity: number) => quantityText({ quantity, unit: item.unit });
  const placeName = (placeId: string | null) => inventory.places.find((p) => p.id === placeId)?.name ?? "";
  const onSites = inventory.sites.flatMap((s) => {
    const line = s.lines.find((l) => l.name === item.name && l.unit === item.unit);
    return line ? [{ ...line, siteId: s.siteId, site: s.name }] : [];
  });

  return (
    <Modal title={item.name} onClose={onClose}>
      <div className="detail">
        {error && <p className="error">{error}</p>}
        <div className="detail-row">
          <span className="stock-now">{item.quantity === null ? "还没盘点" : text(item.quantity)}</span>
          <StockBadge item={item} />
        </div>
        {item.quantity === null && <p className="muted">盘点一次或记一次进货，之后带去工地和带回来的会自动加减。</p>}

        <Settings key={`${item.name} ${item.minQuantity}`} item={item} onSave={(change) => run(() => api.updateMaterial(id, change))} />

        {item.places.length > 0 && (
          <section>
            <h3>放在哪</h3>
            {item.places.map((p) => (
              <div key={p.placeId} className="detail-row">
                {placeName(p.placeId)} <b>{text(p.quantity)}</b>
              </div>
            ))}
          </section>
        )}
        {onSites.length > 0 && (
          <section>
            <h3>工地上还有（不算库存）</h3>
            {onSites.map((s) => (
              <div key={s.siteId} className="detail-row">
                <Link className="site-name" href={`/sites/${s.siteId}`}>
                  <i className={siteColor(s.siteId)} aria-hidden /> {s.site}
                </Link>
                {s.uncounted ? <Badge tone="warn">还没记剩余</Badge> : <b>{text(s.quantity)}</b>}
              </div>
            ))}
          </section>
        )}

        <section>
          <h3>变动记录</h3>
          {item.entries.length === 0 && <p className="muted">还没有记录</p>}
          <ul className="notes records">
            {item.entries.map((e) => (
              <Entry
                key={`${e.kind} ${e.id}`}
                entry={e}
                text={text}
                placeName={placeName}
                onDelete={(what) => void askConfirm(`删除这条${what}记录？库存会重新算。`).then((yes) => yes && run(() => api.deleteStockChange(e.id)))}
              />
            ))}
          </ul>
        </section>

        <button className="secondary" onClick={() => void run(() => api.updateMaterial(id, { active: !item.active }))}>
          {item.active ? "停用这种材料" : "恢复使用"}
        </button>
        {item.active && <p className="muted small">停用后，记材料时不再出现，以前的记录还在。</p>}
      </div>
    </Modal>
  );
}

function Entry({
  entry: e,
  text,
  placeName,
  onDelete,
}: {
  entry: StockEntry;
  text: (quantity: number) => string;
  placeName: (id: string | null) => string;
  onDelete: (what: string) => void;
}) {
  const place = placeName(e.placeId);
  const site = e.site && <Link href={`/sites/${e.site.id}`}>{e.site.name}</Link>;
  const what = { in: "进货", count: "盘点", moved_in: "搬运", moved_out: "搬运", out: null, back: null }[e.kind];
  return (
    <li>
      <div>
        <p>
          {e.kind === "in" && <><b>进货</b> 放到{place}</>}
          {e.kind === "count" && <><b>盘点</b> {place}有 {text(e.quantity)}</>}
          {e.kind === "moved_in" && <><b>搬到</b> {place}，从{placeName(e.otherPlaceId)}</>}
          {e.kind === "moved_out" && <><b>搬走</b> 从{place}到{placeName(e.otherPlaceId)}</>}
          {e.kind === "out" && <><b>带去</b> {site}，从{place}拿</>}
          {e.kind === "back" && <><b>带回</b> {place}，从 {site}</>}
          {e.note && `，${e.note}`}
        </p>
        <span className="muted">
          {e.employeeName}，{dateTime(e.at)}
        </span>
      </div>
      <span className="stock-change">
        {e.after === null ? (
          <small>开始记库存之前</small>
        ) : (
          <>
            <b>{e.change === null ? "" : e.change === 0 ? "一致" : signed(e.change)}</b>
            <small>剩 {e.after}</small>
          </>
        )}
      </span>
      {what && e.kind !== "moved_out" && (
        <button className="icon" aria-label={`删除这条${what}`} onClick={() => onDelete(what)}>
          <Trash2 size={15} />
        </button>
      )}
    </li>
  );
}

function Settings({ item, onSave }: { item: InventoryItem; onSave: (change: { name: string; minQuantity: number | null }) => Promise<boolean> }) {
  const [name, setName] = useState(item.name);
  const [min, setMin] = useState(item.minQuantity === null ? "" : String(item.minQuantity));
  const [busy, setBusy] = useState(false);
  const minQuantity = min.trim() ? Number(min) : null;
  const valid = Boolean(name.trim()) && (minQuantity === null || minQuantity >= 0);
  const changed = name.trim() !== item.name || minQuantity !== item.minQuantity;
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        void onSave({ name: name.trim(), minQuantity }).then(() => setBusy(false));
      }}
    >
      <div className="cols">
        <label>
          名称
          <input value={name} maxLength={100} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          剩多少{item.unit}时提醒补货
          <input inputMode="decimal" placeholder="不提醒" value={min} onChange={(e) => setMin(e.target.value)} />
        </label>
      </div>
      {changed && (
        <div className="actions">
          <button type="submit" disabled={busy || !valid}>
            保存
          </button>
        </div>
      )}
    </form>
  );
}

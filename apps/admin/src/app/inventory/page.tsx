"use client";

import { ClipboardCheck, PackagePlus, Search, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  errorText,
  groupBy,
  materialStock,
  quantityText,
  stockState,
  type InventoryDetail,
  type InventoryItem,
  type StockEntry,
} from "@sparkytalk/shared";
import { Modal } from "@/components/Modal";
import { StockForm } from "@/components/StockForm";
import { Badge, Empty, PageHead, Tabs, siteColor } from "@/components/ui";
import { api } from "@/lib/api";
import { askConfirm } from "@/lib/confirm";
import { notifyDataChanged, useDataChanged } from "@/lib/events";
import { dateTime } from "@/lib/format";

type Filter = "all" | "restock" | "off";

const ENTRY_LABELS: Record<StockEntry["kind"], string> = { in: "进货", count: "盘点", out: "带去", back: "带回" };

export default function InventoryPage() {
  const [items, setItems] = useState<InventoryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [form, setForm] = useState<"in" | "count" | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .inventory()
      .then((rows) => {
        setItems(rows);
        setError(null);
      })
      .catch((err) => setError(errorText(err)));
  }, []);
  useEffect(load, [load]);
  useDataChanged(load);

  const active = items?.filter((m) => m.active) ?? [];
  const restock = active.filter((m) => stockState(m) === "restock");
  const stopped = items?.filter((m) => !m.active) ?? [];
  const wanted = search.trim().toLowerCase();
  const shown = (filter === "all" ? active : filter === "restock" ? restock : stopped).filter((m) => m.name.toLowerCase().includes(wanted));

  return (
    <>
      <PageHead title="库存" meta={items && `${active.length} 种材料`}>
        <button className="secondary" onClick={() => setForm("count")}>
          <ClipboardCheck size={16} aria-hidden /> 盘点
        </button>
        <button onClick={() => setForm("in")}>
          <PackagePlus size={16} aria-hidden /> 进货
        </button>
      </PageHead>
      {error && <p className="error">{error}</p>}
      {items && (
        <section className="card flush">
          <div className="toolbar">
            <Tabs>
              <button aria-pressed={filter === "all"} onClick={() => setFilter("all")}>
                全部
              </button>
              <button aria-pressed={filter === "restock"} onClick={() => setFilter("restock")}>
                该补货 {restock.length}
              </button>
              {stopped.length > 0 && (
                <button aria-pressed={filter === "off"} onClick={() => setFilter("off")}>
                  已停用 {stopped.length}
                </button>
              )}
            </Tabs>
            <label className="filter">
              <Search size={16} aria-hidden />
              <input aria-label="查找材料" placeholder="查找材料" value={search} onChange={(e) => setSearch(e.target.value)} />
            </label>
          </div>
          <div key={filter} className="tab-body">
            {shown.length === 0 ? (
              <Empty title={wanted ? "没有找到这种材料" : filter === "restock" ? "没有要补货的" : "还没有材料"}>
                {!wanted && (filter === "restock" ? "点开一种材料，可以设剩多少时提醒补货" : "点“进货”加第一种材料")}
              </Empty>
            ) : (
              <div className="scroll-x">
                <table className="list numbers">
                  <thead>
                    <tr>
                      <th>材料</th>
                      <th>库存</th>
                      <th>状态</th>
                      <th><span className="sr-only">操作</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((m) => (
                      <tr key={m.id} className="linked" onClick={() => setOpen(m.id)}>
                        <td>{m.name}</td>
                        <td>{m.quantity === null ? <span className="muted">—</span> : <b>{quantityText({ quantity: m.quantity, unit: m.unit })}</b>}</td>
                        <td><State item={m} /></td>
                        <td className="cell-actions">
                          <button className="text">详情</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}
      {form && items && (
        <StockForm
          kind={form}
          items={active}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null);
            notifyDataChanged();
          }}
        />
      )}
      {open && <ItemDetail id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function State({ item }: { item: InventoryItem }) {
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

function ItemDetail({ id, onClose }: { id: string; onClose: () => void }) {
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
  const siteNames = new Map(item.entries.flatMap((e) => (e.site ? [[e.site.id, e.site.name]] : [])));
  const onSites = [...groupBy(item.records, (r) => r.siteId)]
    .map(([siteId, records]) => ({ siteId, ...materialStock(records).stock[0]! }))
    .filter((s) => s.onSite > 0);

  return (
    <Modal title={item.name} onClose={onClose}>
      <div className="detail">
        {error && <p className="error">{error}</p>}
        <div className="detail-row">
          <span className="stock-now">
            {item.quantity === null ? "还没盘点" : quantityText({ quantity: item.quantity, unit: item.unit })}
          </span>
          <State item={item} />
        </div>
        {item.quantity === null && <p className="muted">盘点一次或记一次进货，之后带去工地和带回来的会自动加减。</p>}

        <Settings key={`${item.name} ${item.minQuantity}`} item={item} onSave={(change) => run(() => api.updateMaterial(id, change))} />

        {onSites.length > 0 && (
          <section>
            <h3>放在工地的（不算库存）</h3>
            {onSites.map((s) => (
              <div key={s.siteId} className="detail-row">
                <Link className="site-name" href={`/sites/${s.siteId}`}>
                  <i className={siteColor(s.siteId)} aria-hidden /> {siteNames.get(s.siteId) ?? "工地"}
                </Link>
                {s.uncountedSince ? <Badge tone="warn">还没记剩余</Badge> : <b>{quantityText({ quantity: s.onSite, unit: item.unit })}</b>}
              </div>
            ))}
          </section>
        )}

        <section>
          <h3>库存变动</h3>
          {item.entries.length === 0 && <p className="muted">还没有记录</p>}
          <ul className="notes records">
            {item.entries.map((e) => (
              <li key={`${e.kind} ${e.id}`}>
                <div>
                  <p>
                    <b>{ENTRY_LABELS[e.kind]}</b> {e.site && <Link href={`/sites/${e.site.id}`}>{e.site.name}</Link>}
                    {e.kind === "count" && `有 ${quantityText({ quantity: e.quantity, unit: item.unit })}`}
                    {e.note && ` ${e.note}`}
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
                {(e.kind === "in" || e.kind === "count") && (
                  <button
                    className="icon"
                    aria-label={`删除这条${ENTRY_LABELS[e.kind]}`}
                    onClick={() =>
                      void askConfirm(`删除这条${ENTRY_LABELS[e.kind]}记录？库存会重新算。`).then((yes) => yes && run(() => api.deleteStockChange(e.id)))
                    }
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </li>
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

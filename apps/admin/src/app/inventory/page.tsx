"use client";

import { ClipboardList, PackagePlus, Search, Truck } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  errorText,
  nzDate,
  quantityText,
  shortDate,
  stockState,
  type CountTask,
  type Inventory,
  type InventoryItem,
} from "@sparkytalk/shared";
import { CountTaskForm, TaskDetail, type CountTarget } from "@/components/CountTasks";
import { ItemDetail, StockBadge } from "@/components/InventoryItem";
import { PlaceDetail, VanForm } from "@/components/StockPlaces";
import { StockForm, type StockFormKind } from "@/components/StockForm";
import { Avatar, Badge, Empty, PageHead, Tabs, siteColor } from "@/components/ui";
import { api } from "@/lib/api";
import { notifyDataChanged, useDataChanged } from "@/lib/events";

type Filter = "all" | "restock" | "off";
type Open =
  | { kind: "item" | "place" | "task"; id: string }
  | { kind: "stock"; form: StockFormKind; placeId?: string }
  | { kind: "ask"; target?: CountTarget }
  | { kind: "van" }
  | null;

export default function InventoryPage() {
  const [data, setData] = useState<{ inventory: Inventory; tasks: CountTask[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"items" | "places" | "tasks">("items");
  const [open, setOpen] = useState<Open>(null);

  const load = useCallback(() => {
    Promise.all([api.inventory(), api.countTasks()])
      .then(([inventory, tasks]) => {
        setData({ inventory, tasks });
        setError(null);
      })
      .catch((err) => setError(errorText(err)));
  }, []);
  useEffect(load, [load]);
  useDataChanged(load);

  const close = () => setOpen(null);
  const saved = () => {
    close();
    notifyDataChanged();
  };
  const waiting = data?.tasks.filter((t) => !t.doneAt).length ?? 0;
  const place = open?.kind === "place" && data?.inventory.places.find((p) => p.id === open.id);
  const task = open?.kind === "task" && data?.tasks.find((t) => t.id === open.id);

  return (
    <>
      <PageHead title="库存">
        <button className="secondary" onClick={() => setOpen({ kind: "ask" })}>
          <ClipboardList size={16} aria-hidden /> 让员工盘点
        </button>
        <button onClick={() => setOpen({ kind: "stock", form: "in" })}>
          <PackagePlus size={16} aria-hidden /> 进货
        </button>
      </PageHead>
      {error && <p className="error">{error}</p>}
      {data && (
        <section className="card flush">
          <div className="toolbar">
            <Tabs>
              <button aria-pressed={tab === "items"} onClick={() => setTab("items")}>
                材料
              </button>
              <button aria-pressed={tab === "places"} onClick={() => setTab("places")}>
                放在哪
              </button>
              <button aria-pressed={tab === "tasks"} onClick={() => setTab("tasks")}>
                盘点任务{waiting > 0 && ` ${waiting}`}
              </button>
            </Tabs>
          </div>
          <div key={tab} className="tab-body">
            {tab === "items" && <Items inventory={data.inventory} onOpen={(id) => setOpen({ kind: "item", id })} />}
            {tab === "places" && <Places inventory={data.inventory} onOpen={setOpen} />}
            {tab === "tasks" && <Tasks tasks={data.tasks} onOpen={(id) => setOpen({ kind: "task", id })} />}
          </div>
        </section>
      )}
      {data && open?.kind === "stock" && (
        <StockForm kind={open.form} placeId={open.placeId} inventory={data.inventory} onClose={close} onSaved={saved} />
      )}
      {data && open?.kind === "ask" && <CountTaskForm inventory={data.inventory} target={open.target} onClose={close} onSaved={() => { saved(); setTab("tasks"); }} />}
      {open?.kind === "van" && <VanForm onClose={close} onSaved={saved} />}
      {data && open?.kind === "item" && <ItemDetail id={open.id} inventory={data.inventory} onClose={close} />}
      {data && place && (
        <PlaceDetail
          place={place}
          items={data.inventory.items}
          onClose={close}
          onForm={(form) => setOpen({ kind: "stock", form, placeId: place.id })}
          onAsk={() => setOpen({ kind: "ask", target: { placeId: place.id, siteId: null } })}
        />
      )}
      {task && <TaskDetail task={task} onClose={close} onCancelled={saved} />}
    </>
  );
}

function Items({ inventory, onOpen }: { inventory: Inventory; onOpen: (id: string) => void }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const active = inventory.items.filter((m) => m.active);
  const lists: Record<Filter, InventoryItem[]> = {
    all: active,
    restock: active.filter((m) => stockState(m) === "restock"),
    off: inventory.items.filter((m) => !m.active),
  };
  const wanted = search.trim().toLowerCase();
  const shown = lists[filter].filter((m) => m.name.toLowerCase().includes(wanted));
  const nameOf = new Map(inventory.places.map((p) => [p.id, p.name]));
  return (
    <>
      <div className="filters">
        <label className="filter">
          <Search size={16} aria-hidden />
          <input aria-label="查找材料" placeholder="查找材料" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <select aria-label="显示哪些" value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
          <option value="all">全部材料</option>
          <option value="restock">该补货（{lists.restock.length}）</option>
          {lists.off.length > 0 && <option value="off">已停用（{lists.off.length}）</option>}
        </select>
      </div>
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
                <th>一共有</th>
                <th>放在哪</th>
                <th>状态</th>
                <th><span className="sr-only">操作</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((m) => (
                <tr key={m.id} className="linked" onClick={() => onOpen(m.id)}>
                  <td>{m.name}</td>
                  <td>{m.quantity === null ? <span className="muted">—</span> : <b>{quantityText({ quantity: m.quantity, unit: m.unit })}</b>}</td>
                  <td>{m.places.filter((p) => p.quantity).map((p) => `${nameOf.get(p.placeId)} ${p.quantity}`).join("、") || <span className="muted">—</span>}</td>
                  <td><StockBadge item={m} /></td>
                  <td className="cell-actions">
                    <button className="text">详情</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Places({ inventory: { places, sites, items }, onOpen }: { inventory: Inventory; onOpen: (open: Open) => void }) {
  const kinds = (placeId: string) => items.filter((m) => m.places.some((p) => p.placeId === placeId && p.quantity > 0)).length;
  const counted = (at: string | null) => (at ? shortDate(nzDate(new Date(at))) : <span className="muted">还没盘点过</span>);
  return (
    <>
      <div className="scroll-x">
        <table className="list">
          <thead>
            <tr>
              <th>地点</th>
              <th>材料</th>
              <th>上次盘点</th>
              <th><span className="sr-only">操作</span></th>
            </tr>
          </thead>
          <tbody>
            {places
              .filter((p) => p.active)
              .map((p) => (
                <tr key={p.id} className="linked" onClick={() => onOpen({ kind: "place", id: p.id })}>
                  <td>
                    <b>{p.name}</b>
                    {p.kind === "van" && <small>{p.employeeName ? `${p.employeeName} 在开` : "没指定谁开"}</small>}
                  </td>
                  <td>{kinds(p.id)} 种</td>
                  <td>{counted(p.lastCount)}</td>
                  <td className="cell-actions">
                    <button className="text">打开</button>
                  </td>
                </tr>
              ))}
            {sites.map((s) => (
              <tr key={s.siteId}>
                <td>
                  <Link className="site-name" href={`/sites/${s.siteId}`}>
                    <i className={siteColor(s.siteId)} aria-hidden /> {s.name}
                  </Link>
                  <small>工地，不算库存</small>
                </td>
                <td>
                  {s.lines.length} 种{s.lines.some((l) => l.uncounted) && <small>带去后还没清点</small>}
                </td>
                <td>{counted(s.lastCount)}</td>
                <td className="cell-actions">
                  <button className="text" onClick={() => onOpen({ kind: "ask", target: { placeId: null, siteId: s.siteId } })}>
                    让员工盘点
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="table-foot">
        <button className="secondary" onClick={() => onOpen({ kind: "van" })}>
          <Truck size={16} aria-hidden /> 加一辆工具车
        </button>
      </div>
    </>
  );
}

function Tasks({ tasks, onOpen }: { tasks: CountTask[]; onOpen: (id: string) => void }) {
  if (!tasks.length) {
    return <Empty title="还没有盘点任务">点“让员工盘点”，选工具车或工地，员工手机上就能看到，点完库存自动更新</Empty>;
  }
  const today = nzDate();
  const ordered = [...tasks.filter((t) => !t.doneAt), ...tasks.filter((t) => t.doneAt).sort((a, b) => b.doneAt!.localeCompare(a.doneAt!))];
  const off = (t: CountTask) => t.result?.filter((r) => r.expected !== null && r.expected !== r.counted).length ?? 0;
  return (
    <div className="scroll-x">
      <table className="list">
        <thead>
          <tr>
            <th>点哪里</th>
            <th>谁去点</th>
            <th>哪天前</th>
            <th>情况</th>
            <th><span className="sr-only">操作</span></th>
          </tr>
        </thead>
        <tbody>
          {ordered.map((t) => (
            <tr key={t.id} className="linked" onClick={() => onOpen(t.id)}>
              <td><b>{t.where}</b></td>
              <td>
                <span className="person-cell">
                  <Avatar name={t.assigneeName} /> {t.assigneeName}
                </span>
              </td>
              <td>{shortDate(t.due)}</td>
              <td>
                {!t.doneAt ? (
                  t.due < today ? <Badge tone="bad">过期了</Badge> : <Badge>还没点</Badge>
                ) : off(t) ? (
                  <Badge tone="warn">点完，{off(t)} 种对不上</Badge>
                ) : (
                  <Badge tone="good">点完了</Badge>
                )}
              </td>
              <td className="cell-actions">
                <button className="text">详情</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

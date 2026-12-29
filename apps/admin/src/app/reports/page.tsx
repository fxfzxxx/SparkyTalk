"use client";

import { ListChecks } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import {
  addDays,
  clock,
  dayName,
  describeWork,
  duration,
  errorText,
  groupBy,
  nzDate,
  quantityText,
  shortDate,
  startOfWeek,
  sumMaterials,
  totalMinutes,
  type LocalDate,
  type ReportStay,
  type ReportWork,
  type WorkReport,
} from "@sparkytalk/shared";
import { MaterialList } from "@/components/MaterialList";
import { Modal } from "@/components/Modal";
import { Avatar, Badge, Count, Empty, PageHead, Tabs, siteColor } from "@/components/ui";
import { api } from "@/lib/api";
import { useDataChanged } from "@/lib/events";

type Period = { from: LocalDate; to: LocalDate };

function presets(today: LocalDate): { label: string; period: Period }[] {
  const monday = startOfWeek(today);
  const first = `${today.slice(0, 8)}01`;
  const lastOfPrevious = addDays(first, -1);
  return [
    { label: "本周", period: { from: monday, to: addDays(monday, 6) } },
    { label: "上周", period: { from: addDays(monday, -7), to: addDays(monday, -1) } },
    { label: "本月", period: { from: first, to: addDays(`${addDays(first, 31).slice(0, 8)}01`, -1) } },
    { label: "上月", period: { from: `${lastOfPrevious.slice(0, 8)}01`, to: lastOfPrevious } },
  ];
}

const done = (work: ReportWork[]) => work.filter((w) => w.status === "done");
const workText = (work: ReportWork[]) =>
  describeWork(done(work))
    .map((w) => `${w.label} ${w.count}`)
    .join("、");
const materialText = (lines: Parameters<typeof sumMaterials>[0]) =>
  sumMaterials(lines)
    .map((m) => `${m.name} ${quantityText(m)}`)
    .join("、");

export default function ReportsPage() {
  const choices = presets(nzDate());
  const [period, setPeriod] = useState<Period>(choices[0]!.period);
  const [report, setReport] = useState<WorkReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"sites" | "people" | "materials">("sites");
  const [open, setOpen] = useState<{ kind: "site" | "person" | "material"; id: string } | "materials" | null>(null);
  const [version, setVersion] = useState(0);
  useDataChanged(useReload(setVersion));

  const { from, to } = period;
  useEffect(() => {
    let current = true;
    if (!from || !to || from > to) return setError("结束日期要在开始日期之后");
    api.workReport(from, to).then(
      (r) => {
        if (!current) return; // another period was picked in the meantime
        setReport(r);
        setError(null);
      },
      (err) => current && setError(errorText(err)),
    );
    return () => {
      current = false;
    };
  }, [from, to, version]);

  const missing = report?.stays.filter((s) => s.minutes === null) ?? [];
  const worked = report ? { people: new Set(report.stays.map((s) => s.employeeId)).size, sites: new Set(report.stays.map((s) => s.siteId)).size } : null;

  return (
    <>
      <PageHead title="总结">
        <button className="secondary" onClick={() => setOpen("materials")}>
          <ListChecks size={16} /> 材料清单
        </button>
      </PageHead>
      {error && <p className="error">{error}</p>}
      <section className="card report-top">
        <div className="toolbar">
          <Tabs>
            {choices.map((c) => (
              <button key={c.label} aria-pressed={c.period.from === from && c.period.to === to} onClick={() => setPeriod(c.period)}>
                {c.label}
              </button>
            ))}
          </Tabs>
          <div className="period">
            <input type="date" aria-label="从" value={from} max={to} onChange={(e) => setPeriod({ ...period, from: e.target.value })} />
            到
            <input type="date" aria-label="到" value={to} min={from} onChange={(e) => setPeriod({ ...period, to: e.target.value })} />
          </div>
        </div>
        {report && worked && (
          <dl className="stats">
            <div>
              <dt>总工时</dt>
              <dd>
                <Count value={Math.round(totalMinutes(report.stays) / 60)} />
              </dd>
              <small>小时，按打卡算</small>
            </div>
            <div>
              <dt>出工</dt>
              <dd>
                <Count value={worked.people} />
              </dd>
              <small>人</small>
            </div>
            <div>
              <dt>去过的工地</dt>
              <dd>
                <Count value={worked.sites} />
              </dd>
              <small>个</small>
            </div>
            <div>
              <dt>完成的活</dt>
              <dd>
                <Count value={done(report.work).length} />
              </dd>
              <small>项（房间的阶段或工作项）</small>
            </div>
          </dl>
        )}
        {missing.length > 0 && (
          <p className="warn-note">
            有 {missing.length} 次到场没打离场卡，不知道几点走的，没有算进工时：
            {missing.slice(0, 3).map((s) => `${nameIn(report!.people, s.employeeId)} ${shortDate(s.date)}`).join("、")}
            {missing.length > 3 && " 等"}
          </p>
        )}
      </section>

      {report && (
        <section className="card flush">
          <div className="toolbar">
            <Tabs>
              <button aria-pressed={tab === "sites"} onClick={() => setTab("sites")}>
                按工地
              </button>
              <button aria-pressed={tab === "people"} onClick={() => setTab("people")}>
                按员工
              </button>
              <button aria-pressed={tab === "materials"} onClick={() => setTab("materials")}>
                按材料
              </button>
            </Tabs>
          </div>
          <div key={tab} className="tab-body">
            {tab === "sites" && <SitesTable report={report} onOpen={(id) => setOpen({ kind: "site", id })} />}
            {tab === "people" && <PeopleTable report={report} onOpen={(id) => setOpen({ kind: "person", id })} />}
            {tab === "materials" && <MaterialsTable report={report} onOpen={(id) => setOpen({ kind: "material", id })} />}
          </div>
        </section>
      )}

      {open === "materials" && <MaterialList onClose={() => { setOpen(null); setVersion((v) => v + 1); }} />}
      {report && open && open !== "materials" &&
        (open.kind === "site" ? (
          <SiteDetail report={report} id={open.id} onClose={() => setOpen(null)} />
        ) : open.kind === "material" ? (
          <MaterialDetail report={report} id={open.id} onClose={() => setOpen(null)} />
        ) : (
          <PersonDetail report={report} id={open.id} onClose={() => setOpen(null)} />
        ))}
    </>
  );
}

/** A stable callback, so the listener isn't added again on every render. */
function useReload(set: (fn: (v: number) => number) => void) {
  return useState(() => () => set((v) => v + 1))[0];
}

const nameIn = (list: { id: string; name: string }[], id: string) => list.find((x) => x.id === id)?.name ?? "";

/** Everything recorded for one site or one person in the period. */
const pick = (r: WorkReport, key: "siteId" | "employeeId", id: string) => ({
  stays: r.stays.filter((x) => x[key] === id),
  work: r.work.filter((x) => x[key] === id),
  notes: r.notes.filter((x) => x[key] === id),
  moves: r.moves.filter((x) => x[key] === id),
});

function Hours({ stays }: { stays: ReportStay[] }) {
  if (stays.length && stays.every((s) => s.minutes === null)) return <Badge tone="warn">没打离场卡</Badge>;
  return stays.length ? <b>{duration(totalMinutes(stays))}</b> : <span className="muted">—</span>;
}
const OrDash = ({ text }: { text: string }) => (text ? <>{text}</> : <span className="muted">—</span>);

function SitesTable({ report, onOpen }: { report: WorkReport; onOpen: (id: string) => void }) {
  const rows = report.sites
    .map((s) => ({ ...s, ...pick(report, "siteId", s.id), uses: report.uses.filter((u) => u.siteId === s.id) }))
    .filter((s) => s.stays.length || s.work.length || s.moves.length || s.notes.length)
    .sort((a, b) => totalMinutes(b.stays) - totalMinutes(a.stays));
  if (!rows.length) return <Empty title="这段时间没有记录">换一个时间段看看</Empty>;
  return (
    <div className="scroll-x">
      <table className="list">
        <thead>
          <tr>
            <th>工地</th>
            <th>工时</th>
            <th>谁去了</th>
            <th>完成的活</th>
            <th>用了的材料</th>
            <th><span className="sr-only">操作</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id} className="linked" onClick={() => onOpen(s.id)}>
              <td>
                <span className="site-name">
                  <i className={siteColor(s.id)} aria-hidden /> {s.name}
                </span>
              </td>
              <td><Hours stays={s.stays} /></td>
              <td>
                <span className="faces">
                  {[...groupBy(s.stays, (x) => x.employeeId).keys()].map((id) => (
                    <span key={id} title={nameIn(report.people, id)}>
                      <Avatar name={nameIn(report.people, id)} />
                    </span>
                  ))}
                </span>
              </td>
              <td className="clip"><OrDash text={workText(s.work)} /></td>
              <td className="clip"><OrDash text={materialText(s.uses)} /></td>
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

function PeopleTable({ report, onOpen }: { report: WorkReport; onOpen: (id: string) => void }) {
  const rows = report.people
    .map((p) => ({ ...p, ...pick(report, "employeeId", p.id) }))
    .filter((p) => p.stays.length || p.work.length || p.notes.length)
    .sort((a, b) => totalMinutes(b.stays) - totalMinutes(a.stays));
  if (!rows.length) return <Empty title="这段时间没有记录">换一个时间段看看</Empty>;
  return (
    <div className="scroll-x">
      <table className="list">
        <thead>
          <tr>
            <th>员工</th>
            <th>工时</th>
            <th>天数</th>
            <th>去过的工地</th>
            <th>完成的活</th>
            <th><span className="sr-only">操作</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id} className="linked" onClick={() => onOpen(p.id)}>
              <td>
                <span className="person-cell">
                  <Avatar name={p.name} /> <b>{p.name}</b>
                </span>
              </td>
              <td><Hours stays={p.stays} /></td>
              <td>{new Set(p.stays.map((s) => s.date)).size || "—"}</td>
              <td className="clip">
                <OrDash text={[...groupBy(p.stays, (s) => s.siteId).keys()].map((id) => nameIn(report.sites, id)).join("、")} />
              </td>
              <td className="clip"><OrDash text={workText(p.work)} /></td>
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

const materialKey = (m: { name: string; unit: string }) => `${m.name.toLowerCase()} ${m.unit}`;

/** How much was used, most sites first. What came and went is on each site's own page. */
function MaterialsTable({ report, onOpen }: { report: WorkReport; onOpen: (key: string) => void }) {
  const rows = [...groupBy(report.uses, materialKey)]
    .map(([key, uses]) => ({ key, ...sumMaterials(uses)[0]!, sites: groupBy(uses, (u) => u.siteId).size }))
    .filter((m) => m.quantity)
    .sort((x, y) => y.sites - x.sites || x.name.localeCompare(y.name, "zh-CN"));
  const open = groupBy(report.stock.filter((s) => s.uncountedSince), (s) => s.siteId);
  return (
    <>
      {open.size > 0 && (
        <p className="warn-note">
          还没记剩余，用量没算进来：
          {[...open].map(([id, list]) => `${nameIn(report.sites, id)}（${list.map((s) => s.name).join("、")}）`).join("、")}
        </p>
      )}
      {rows.length === 0 ? (
        <Empty title="这段时间还没有算出用量">工人记了带去的材料，收工时再记剩多少，这里就会显示用了多少</Empty>
      ) : (
        <div className="scroll-x">
          <table className="list numbers">
            <thead>
              <tr>
                <th>材料</th>
                <th>用量</th>
                <th>用在几个工地</th>
                <th><span className="sr-only">操作</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.key} className="linked" onClick={() => onOpen(m.key)}>
                  <td>{m.name}</td>
                  <td><b>{quantityText(m)}</b></td>
                  <td>{m.sites}</td>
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

function MaterialDetail({ report, id, onClose }: { report: WorkReport; id: string; onClose: () => void }) {
  const uses = report.uses.filter((u) => materialKey(u) === id);
  const total = sumMaterials(uses)[0];
  const sites = [...groupBy(uses, (u) => u.siteId)]
    .map(([siteId, list]) => ({ siteId, list, ...sumMaterials(list)[0]! }))
    .sort((a, b) => b.quantity - a.quantity);
  const open = report.stock.filter((s) => materialKey(s) === id && s.uncountedSince);
  if (!total) return null;
  return (
    <Modal title={total.name} onClose={onClose}>
      <div className="detail">
        <p className="muted">
          {shortDate(report.from)} 到 {shortDate(report.to)}，一共用了 {quantityText(total)}
        </p>
        <Part title="用在哪个工地">
          {sites.map((s) => (
            <div key={s.siteId} className="detail-day">
              <div className="detail-row">
                <Link className="site-name" href={`/sites/${s.siteId}`}>
                  <i className={siteColor(s.siteId)} aria-hidden /> {nameIn(report.sites, s.siteId)}
                </Link>
                <b>{quantityText(s)}</b>
              </div>
              {[...groupBy(s.list, (u) => u.date)].map(([date, list]) => (
                <div key={date} className="detail-row muted small">
                  <span>{shortDate(date)}</span>
                  <span>{quantityText(sumMaterials(list)[0]!)}</span>
                </div>
              ))}
            </div>
          ))}
        </Part>
        {open.length > 0 && (
          <p className="warn-text">还没记剩余，用量没算进来：{open.map((s) => nameIn(report.sites, s.siteId)).join("、")}</p>
        )}
        <p className="muted small">用量记在清点剩余的那天。</p>
      </div>
    </Modal>
  );
}

const FEW_DAYS = 5;
/** Each day's hours, or just the number of days when there are many (the person's own page has them all). */
function daysText(stays: ReportStay[]) {
  const days = [...groupBy(stays, (s) => s.date)];
  if (days.length > FEW_DAYS) return `${days.length} 天，${shortDate(days[0]![0])} 到 ${shortDate(days.at(-1)![0])}`;
  return days
    .map(([date, list]) => `${shortDate(date)} ${list.every((s) => s.minutes === null) ? "没打离场卡" : duration(totalMinutes(list))}`)
    .join("、");
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function WorkLines({ work }: { work: ReportWork[] }) {
  const lists = [
    { label: "", items: done(work) },
    { label: "在做，", items: work.filter((w) => w.status === "in_progress") },
  ];
  return lists.flatMap(({ label, items }) =>
    describeWork(items).map((w) => (
      <p key={label + w.label}>
        <Badge tone={label ? "warn" : "good"}>{label + w.label}</Badge> {w.text}
      </p>
    )),
  );
}

function SiteDetail({ report, id, onClose }: { report: WorkReport; id: string; onClose: () => void }) {
  const { stays, work, notes } = pick(report, "siteId", id);
  const people = [...groupBy(stays, (s) => s.employeeId)];
  const stock = report.stock.filter((s) => s.siteId === id);
  const uses = sumMaterials(report.uses.filter((u) => u.siteId === id));
  return (
    <Modal title={nameIn(report.sites, id)} onClose={onClose}>
      <div className="detail">
        <p className="muted">
          {shortDate(report.from)} 到 {shortDate(report.to)}，一共 {duration(totalMinutes(stays))}
        </p>
        <Part title="谁花了多少时间">
          {people.map(([person, mine]) => (
            <div key={person} className="detail-row">
              <Avatar name={nameIn(report.people, person)} />
              <span>
                <b>{nameIn(report.people, person)}</b>
                <small>{daysText(mine)}</small>
              </span>
              <Hours stays={mine} />
            </div>
          ))}
          {!people.length && <p className="muted">没有到场记录</p>}
        </Part>
        <Part title="做了什么">
          <WorkLines work={work} />
          {!work.length && <p className="muted">没有更新过进度</p>}
        </Part>
        <Part title="材料">
          {uses.map((m) => (
            <div key={`${m.name} ${m.unit}`} className="detail-row">
              <span>{m.name}</span>
              <b>用了 {quantityText(m)}</b>
            </div>
          ))}
          {!uses.length && <p className="muted">还没有算出用量</p>}
          {stock.some((s) => s.uncountedSince) && (
            <p className="warn-text">
              还没记剩余：{stock.filter((s) => s.uncountedSince).map((s) => s.name).join("、")}
            </p>
          )}
        </Part>
        {notes.length > 0 && (
          <Part title="备注">
            {notes.map((n, i) => (
              <p key={i}>
                {n.note}
                <small>
                  {nameIn(report.people, n.employeeId)}，{shortDate(n.date)}
                </small>
              </p>
            ))}
          </Part>
        )}
        <Link className="button-link" href={`/sites/${id}`}>
          打开工地
        </Link>
      </div>
    </Modal>
  );
}

function PersonDetail({ report, id, onClose }: { report: WorkReport; id: string; onClose: () => void }) {
  const mine = pick(report, "employeeId", id);
  const days = [...new Set([...mine.stays, ...mine.work, ...mine.notes].map((x) => x.date))].sort().reverse();
  return (
    <Modal title={nameIn(report.people, id)} onClose={onClose}>
      <div className="detail">
        <p className="muted">
          {shortDate(report.from)} 到 {shortDate(report.to)}，一共 {duration(totalMinutes(mine.stays))}
        </p>
        {days.map((date) => {
          const on = <T extends { date: string }>(list: T[]) => list.filter((x) => x.date === date);
          const sites = [...new Set([...on(mine.stays), ...on(mine.work), ...on(mine.notes)].map((x) => x.siteId))];
          return (
            <Part key={date} title={`${shortDate(date)} ${dayName(date)}`}>
              {sites.map((siteId) => {
                const at = <T extends { siteId: string }>(list: T[]) => list.filter((x) => x.siteId === siteId);
                const stays = at(on(mine.stays));
                return (
                  <div key={siteId} className="detail-day">
                    <div className="detail-row">
                      <span className="site-name">
                        <i className={siteColor(siteId)} aria-hidden /> {nameIn(report.sites, siteId)}
                      </span>
                      <Hours stays={stays} />
                    </div>
                    {stays.length > 0 && (
                      <small>{stays.map((s) => `${clock(s.start)}–${s.end !== null ? clock(s.end) : s.minutes === null ? "没打离场卡" : "现在"}`).join("、")}</small>
                    )}
                    <WorkLines work={at(on(mine.work))} />
                    {at(on(mine.notes)).map((n, i) => (
                      <p key={i}>备注：{n.note}</p>
                    ))}
                  </div>
                );
              })}
            </Part>
          );
        })}
        <p className="muted small">完成的活记在更新进度的人名下。几个人一起做的，看工地详情更准。</p>
      </div>
    </Modal>
  );
}

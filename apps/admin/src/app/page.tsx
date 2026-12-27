"use client";

import { ArrowUpRight, ChevronLeft, ChevronRight, CircleAlert, Plus, Sparkles } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  STAGE_LABELS,
  Stage,
  addDays,
  nzDate,
  type PlanRow,
  type SiteRow,
  type VisitRow,
} from "@sparkytalk/shared";
import { useAiPanel, useMe } from "@/components/AuthShell";
import { DayBoard, dayState, wentOffPlan, type PersonDay } from "@/components/DayBoard";
import { Gauge } from "@/components/Gauge";
import { useOverview } from "@/components/Overview";
import { ScheduleForm } from "@/components/ScheduleForm";
import { StageRooms } from "@/components/StageRooms";
import { Badge, Count, Empty, PageHead, ProgressBar, Tabs } from "@/components/ui";
import { api } from "@/lib/api";
import { ATTENTION_LABEL, attentionItems } from "@/lib/attention";
import { errorText } from "@/lib/errors";
import { notifyDataChanged, useDataChanged } from "@/lib/events";
import { dayName, shortDate } from "@/lib/format";
import { clock, nzMinutes, toStays } from "@/lib/timeline";

const STEPS = [...Stage.options, "finished"] as const;
const stepLabel = (s: (typeof STEPS)[number]) => (s === "finished" ? "已完工" : STAGE_LABELS[s].zh);

function greeting(name: string) {
  const hour = Math.floor(nzMinutes(new Date()) / 60);
  const hello = hour < 5 ? "夜深了" : hour < 12 ? "早上好" : hour < 18 ? "下午好" : "晚上好";
  return `${hello}，${/\p{Script=Han}/u.test(name) ? name : name.split(" ")[0]}`;
}

/** Home: one day at a glance, what needs attention, and plan vs actual (CLAUDE.md §6). */
export default function BoardPage() {
  const me = useMe();
  const openAi = useAiPanel();
  const overview = useOverview();
  const today = nzDate();
  const [date, setDate] = useState(today);
  const [data, setData] = useState<{ plan: PlanRow[]; visits: VisitRow[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<PlanRow | "new" | null>(null);
  const [heroId, setHeroId] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const attentionRef = useRef<HTMLElement>(null);
  useDataChanged(useCallback(() => setVersion((v) => v + 1), []));

  useEffect(() => {
    let stale = false;
    api
      .board(date)
      .then((d) => {
        if (stale) return;
        setData(d);
        setError(null);
      })
      .catch((err) => !stale && setError(errorText(err)));
    return () => {
      stale = true;
    };
  }, [date, version]);

  const byId = new Map<string, PersonDay>();
  const add = (id: string, name: string) => {
    const entry = byId.get(id) ?? { id, name, plan: [], visits: [] };
    byId.set(id, entry);
    return entry;
  };
  for (const p of data?.plan ?? []) add(p.employeeId, p.employeeName).plan.push(p);
  for (const v of data?.visits ?? []) add(v.employeeId, v.employeeName).visits.push(v);
  const people = [...byId.values()];

  const active = data?.plan.filter((p) => p.status === "planned") ?? [];
  const planned = new Set(active.map((p) => p.employeeId)).size;
  const states = people.map((p) => ({ person: p, key: dayState(p, date).key }));
  const onSite = states.filter((s) => s.key === "on-site" || s.key === "off-plan");
  const missing = states.filter((s) => s.key === "missing");
  const offPlan = people.filter(wentOffPlan);
  const firstIn = Math.min(...people.flatMap((p) => toStays(p.visits).map((s) => s.start)));
  const past = date <= today;
  const names = (list: PersonDay[]) => list.map((p) => p.name).join("、");
  const stats = [
    { label: "安排出工", value: planned, note: `${new Set(active.map((p) => p.siteId)).size} 个工地` },
    { label: "现在在场", value: past ? onSite.length : null, note: Number.isFinite(firstIn) ? `最早 ${clock(firstIn)} 到` : "还没有记录" },
    { label: "还没到场", value: past ? missing.length : null, note: names(missing.map((s) => s.person)) || (past ? "都到了" : "还没到这天") },
    { label: "去了计划外", value: past ? offPlan.length : null, note: names(offPlan) || (past ? "都按计划" : "还没到这天") },
  ];

  const sites = overview?.sites.filter((s) => !s.archived) ?? [];
  const items = data && overview ? attentionItems({ date, ...data, staff: overview.staff, sites }) : [];
  const kinds = [...new Set(items.map((i) => i.kind))].map((kind) => {
    const same = items.filter((i) => i.kind === kind);
    return { kind, level: same[0]!.level, count: same.length };
  });

  const crew = (id: string) => new Set(active.filter((e) => e.siteId === id).map((e) => e.employeeId)).size;
  // Sites with work that day, most people first; every active site when nobody is scheduled.
  const busy = sites.filter((s) => crew(s.id)).sort((a, b) => crew(b.id) - crew(a.id));
  const heroSites = busy.length ? busy : sites;
  const heroIndex = Math.max(0, heroSites.findIndex((s) => s.id === heroId));
  const hero = heroSites[heroIndex];
  const showHero = (step: number) =>
    setHeroId(heroSites[(heroIndex + step + heroSites.length) % heroSites.length]!.id);
  const heroOnSite = hero && past ? people.filter((p) => toStays(p.visits).some((s) => s.siteId === hero.id && s.end === null)).length : 0;

  const steps = STEPS.map((s) => ({ step: s, rooms: sites.reduce((n, site) => n + site.progress.rooms[s], 0) }));
  const roomCount = steps.reduce((n, s) => n + s.rooms, 0);
  const busiest = Math.max(...steps.filter((s) => s.step !== "finished").map((s) => s.rooms));
  const cells = sites.reduce((n, s) => ({ done: n.done + s.progress.done, total: n.total + s.progress.total }), { done: 0, total: 0 });

  const dayTitle = date === today ? "今天" : `${shortDate(date)}`;
  const showAttention = () => attentionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });

  return (
    <>
      <PageHead
        title={greeting(me.name)}
        extra={
          items.length > 0 && (
            <button className="lime chip" onClick={showAttention}>
              <CircleAlert size={16} aria-hidden /> {items.length} 件事要处理
            </button>
          )
        }
      >
        <button onClick={() => setEditing("new")}>
          <Plus size={18} aria-hidden /> 安排工作
        </button>
      </PageHead>
      {error && <p className="error">{error}</p>}

      <div className="home-top">
        {hero && (
          <article className="card hero">
            <div className="hero-art">
              <div className="hero-chips">
                <span className="chip white">
                  {crew(hero.id) ? `${dayTitle}安排 ${crew(hero.id)} 人` : `${dayTitle}没有安排`}
                </span>
                {heroSites.length > 1 && (
                  <div className="switcher" role="group" aria-label="切换工地">
                    <button className="round" aria-label="上一个工地" onClick={() => showHero(-1)}>
                      <ChevronLeft size={16} aria-hidden />
                    </button>
                    <span aria-live="polite">
                      {heroIndex + 1}/{heroSites.length}
                    </span>
                    <button className="round" aria-label="下一个工地" onClick={() => showHero(1)}>
                      <ChevronRight size={16} aria-hidden />
                    </button>
                  </div>
                )}
              </div>
              <div key={hero.id} className="hero-body">
              <div className="hero-info">
                <header>
                  <div>
                    <h2>{hero.displayName}</h2>
                    <small>{hero.officialAddress ?? hero.legalDescription ?? "地址未填写"}</small>
                  </div>
                  <Link className="round" href={`/sites/${hero.id}`} aria-label={`打开 ${hero.displayName}`}>
                    <ArrowUpRight size={18} aria-hidden />
                  </Link>
                </header>
                <ProgressBar {...hero.progress} />
                <dl className="trio">
                  <div>
                    <dt>现在在场</dt>
                    <dd>{heroOnSite} 人</dd>
                  </div>
                  <div>
                    <dt>房间</dt>
                    <dd>{hero.levels.reduce((n, l) => n + l.rooms.length, 0)} 间</dd>
                  </div>
                  <div>
                    <dt>工作项</dt>
                    <dd>
                      {hero.items.filter((i) => i.status === "done").length}/{hero.items.length}
                    </dd>
                  </div>
                </dl>
              </div>
              <StageRooms site={hero} />
              </div>
            </div>
          </article>
        )}

        <section className="card overview">
          <header className="card-head">
            <h2>概览</h2>
            <Tabs>
              {[
                { d: addDays(today, -1), label: "昨天" },
                { d: today, label: "今天" },
                { d: addDays(today, 1), label: "明天" },
              ].map(({ d, label }) => (
                <button key={d} aria-pressed={d === date} onClick={() => setDate(d)}>
                  {label}
                </button>
              ))}
            </Tabs>
          </header>
          <dl className="stats">
            {stats.map((s) => (
              <div key={s.label}>
                <dt>{s.label}</dt>
                <dd>{data ? s.value === null ? "—" : <Count value={s.value} /> : ""}</dd>
                <small>{s.note}</small>
              </div>
            ))}
          </dl>
          <div className="pipeline">
            <header>
              <h3>房间施工阶段</h3>
              <span className="muted">
                {sites.length} 个工地，{roomCount} 间房
              </span>
              <Link href="/sites">
                打开 <ChevronRight size={16} aria-hidden />
              </Link>
            </header>
            <ol>
              {steps.map(({ step, rooms }) => (
                <li
                  key={step}
                  style={{ flexGrow: rooms }}
                  className={step === "finished" ? "finished" : rooms > 0 && rooms === busiest ? "main" : undefined}
                >
                  <b>{rooms}</b>
                  <span>{stepLabel(step)}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>
      </div>

      <div className="home-mid">
        <div className="home-main">
        <section className="card flush" ref={attentionRef}>
          <header className="card-head">
            <div>
              <h2>需要处理</h2>
              <p className="muted">
                {shortDate(date)} {dayName(date)}，共 {items.length} 件
              </p>
            </div>
          </header>
          {data && items.length === 0 && <Empty title="没有需要处理的事">计划和实际一致，工地都已定位。</Empty>}
          {items.length > 0 && (
            <div className="scroll-x">
              <table className="list">
                <thead>
                  <tr>
                    <th>谁 / 哪里</th>
                    <th>问题</th>
                    <th>情况</th>
                    <th>优先级</th>
                    <th>
                      <span className="sr-only">操作</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((i) => (
                    <tr key={i.id}>
                      <td>
                        {i.title}
                        <small>{i.detail}</small>
                      </td>
                      <td>
                        <Badge>{ATTENTION_LABEL[i.kind]}</Badge>
                      </td>
                      <td className="soft">{i.reason}</td>
                      <td>
                        {i.level === "high" ? <Badge tone="bad">高</Badge> : i.level === "medium" ? <Badge tone="warn">中</Badge> : <Badge>低</Badge>}
                      </td>
                      <td className="cell-actions">
                        <Link className="round small" href={i.href} aria-label={`处理：${i.title} ${ATTENTION_LABEL[i.kind]}`}>
                          <ArrowUpRight size={16} aria-hidden />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

      <section className="card flush">
        <header className="card-head">
          <div>
            <h2>计划和实际</h2>
            <p className="muted">
              {shortDate(date)} {dayName(date)}，上面是计划，下面是实际在场
            </p>
          </div>
          <div className="actions">
            <button className="round" aria-label="前一天" onClick={() => setDate(addDays(date, -1))}>
              <ChevronLeft size={18} aria-hidden />
            </button>
            <input type="date" aria-label="日期" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
            <button className="round" aria-label="后一天" onClick={() => setDate(addDays(date, 1))}>
              <ChevronRight size={18} aria-hidden />
            </button>
          </div>
        </header>
        {data && people.length === 0 && (
          <Empty title="这一天还没有安排">
            点右上角「安排工作」，或者到 <Link href="/schedule">排班</Link> 看整周。
          </Empty>
        )}
        {people.length > 0 && <DayBoard people={people} date={date} onEdit={setEditing} />}
      </section>
        </div>

        <div className="home-side">
          <section className="card secretary">
            <header>
              <Sparkles size={18} aria-hidden />
              <h3>老板秘书</h3>
              <span className="mono">{dayTitle}</span>
            </header>
            <h2>{items.length ? `${dayTitle}有 ${items.length} 件事要你看一下` : `${dayTitle}一切按计划`}</h2>
            <ul>
              {kinds.map((k) => (
                <li key={k.kind}>
                  <i className={`dot ${k.level}`} aria-hidden /> {k.count} 个{ATTENTION_LABEL[k.kind]}
                </li>
              ))}
            </ul>
            <button className="lime" onClick={openAi}>
              用一句话调整
            </button>
          </section>
          {cells.total > 0 && (
            <section className="card total">
              <header className="card-head">
                <h2>总体进度</h2>
                <Link className="round" href="/sites" aria-label="所有工地">
                  <ArrowUpRight size={18} aria-hidden />
                </Link>
              </header>
              <div className="total-body">
                <Gauge percent={Math.round((cells.done / cells.total) * 100)} label="已完成" />
                {[...sites]
                  .sort((a, b) => b.progress.done / b.progress.total - a.progress.done / a.progress.total)
                  .slice(0, 3)
                  .map((s) => (
                    <Link key={s.id} href={`/sites/${s.id}`}>
                      <span>{s.displayName}</span>
                      <span className="mono">
                        {s.progress.done} / {s.progress.total}
                      </span>
                    </Link>
                  ))}
              </div>
            </section>
          )}
        </div>
      </div>

      {editing && (
        <ScheduleForm
          draft={{ date }}
          entry={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            notifyDataChanged();
          }}
        />
      )}
    </>
  );
}

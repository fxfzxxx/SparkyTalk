"use client";

import { Archive, ArchiveRestore, MapPin, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  PERIOD_LABELS,
  addDays,
  dayName,
  errorText,
  nzDate,
  parseLocation,
  shortDate,
  type PlanRow,
  type Site,
  type SiteRow,
} from "@sparkytalk/shared";
import { Modal } from "@/components/Modal";
import { ScheduleForm } from "@/components/ScheduleForm";
import { SiteForm } from "@/components/SiteForm";
import { SiteMaterials } from "@/components/SiteMaterials";
import { SiteProgressView } from "@/components/SiteProgressView";
import { StageRooms } from "@/components/StageRooms";
import { Avatar, Badge, Empty, PageHead, ProgressBar, Tabs } from "@/components/ui";
import { api } from "@/lib/api";
import { askConfirm } from "@/lib/confirm";
import { notifyDataChanged, useDataChanged } from "@/lib/events";

const SOURCE_LABEL: Record<NonNullable<Site["locationSource"]>, string> = {
  geocode: "地址定位",
  parcel: "地块边界",
  pin: "手动设定",
  onsite: "现场设定",
  learned: "自动学习",
};
const UPCOMING_DAYS = 28;

export default function SitePage() {
  const { id } = useParams<{ id: string }>();
  const [site, setSite] = useState<SiteRow | null | undefined>(undefined);
  const [upcoming, setUpcoming] = useState<PlanRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"edit" | "location" | "schedule" | PlanRow | null>(null);

  const [tab, setTab] = useState<"progress" | "materials" | "schedule" | "notes">("progress");

  const load = useCallback(() => {
    const today = nzDate();
    Promise.all([api.sites(), api.scheduleRange(today, addDays(today, UPCOMING_DAYS), id)])
      .then(([sites, { plan }]) => {
        setSite(sites.find((s) => s.id === id) ?? null);
        setUpcoming(plan);
        setError(null);
      })
      .catch((err) => setError(errorText(err)));
  }, [id]);
  useEffect(load, [load]);
  useDataChanged(load);

  const saved = () => {
    setDialog(null);
    notifyDataChanged();
  };

  async function setArchived(archived: boolean) {
    const warning = upcoming.length ? `还有 ${upcoming.length} 个未来的安排不会自动取消。` : "";
    if (archived && !(await askConfirm(`归档这个工地？归档后不能再排班，可以随时恢复。${warning}`))) return;
    try {
      await api.updateSite(id, { archived });
      notifyDataChanged();
    } catch (err) {
      setError(errorText(err));
    }
  }

  if (site === undefined) return error ? <p className="error">{error}</p> : null;
  if (site === null) {
    return (
      <p className="card">
        找不到这个工地。<Link href="/sites">返回工地列表</Link>
      </p>
    );
  }

  return (
    <>
      <PageHead
        crumb={{ href: "/sites", label: "工地" }}
        title={site.displayName}
        meta={
          <>
            {site.archived ? <Badge>已归档</Badge> : <Badge tone="info">进行中</Badge>}
            <ProgressBar {...site.progress} />
          </>
        }
      >
        <button className="secondary" onClick={() => void setArchived(!site.archived)}>
          {site.archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
          {site.archived ? "恢复" : "归档"}
        </button>
        <button className="secondary" onClick={() => setDialog("edit")}>
          <Pencil size={15} /> 编辑
        </button>
        {!site.archived && (
          <button onClick={() => setDialog("schedule")}>
            <Plus size={16} /> 安排工作
          </button>
        )}
      </PageHead>
      {error && <p className="error">{error}</p>}

      <div className="record">
        <section className="card record-side">
          <div className="record-art">
            <StageRooms site={site} />
          </div>
          <h2>工地资料</h2>
          <dl className="facts">
            <dt>地址</dt>
            <dd>{site.officialAddress ?? <span className="muted">未填写</span>}</dd>
            <dt>Lot / DP</dt>
            <dd>{site.legalDescription ?? <span className="muted">未填写</span>}</dd>
            <dt>别名</dt>
            <dd>{site.aliases.join("、") || <span className="muted">没有</span>}</dd>
            <dt>面积</dt>
            <dd>{site.floorAreaM2 ? `${site.floorAreaM2} m²` : <span className="muted">未填写</span>}</dd>
            <dt>位置</dt>
            <dd>
              {site.location ? (
                <a
                  className="with-icon"
                  href={`https://www.google.com/maps?q=${site.location.lat},${site.location.lng}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <MapPin size={14} aria-hidden /> 在地图上查看
                </a>
              ) : (
                <span className="muted">工人第一次到场时自动设定</span>
              )}
              {site.locationSource && <small>{SOURCE_LABEL[site.locationSource]}</small>}
              <button className="text" onClick={() => setDialog("location")}>
                {site.location ? "修改位置" : "现在设定"}
              </button>
            </dd>
          </dl>
        </section>

        <section className="card flush record-main">
          <div className="toolbar">
            <Tabs>
              <button aria-pressed={tab === "progress"} onClick={() => setTab("progress")}>
                施工进度
              </button>
              <button aria-pressed={tab === "materials"} onClick={() => setTab("materials")}>
                材料
              </button>
              <button aria-pressed={tab === "schedule"} onClick={() => setTab("schedule")}>
                安排 <span>{upcoming.length}</span>
              </button>
              <button aria-pressed={tab === "notes"} onClick={() => setTab("notes")}>
                备注
              </button>
            </Tabs>
          </div>
          <div key={tab} className="tab-body">
          {tab === "materials" ? (
            <SiteMaterials siteId={site.id} onChanged={notifyDataChanged} />
          ) : tab === "schedule" ? (
            upcoming.length === 0 ? (
              <Empty title="未来 4 周还没有安排" />
            ) : (
              <div className="scroll-x">
                <table className="list">
                  <thead>
                    <tr>
                      <th>日期</th>
                      <th>员工</th>
                      <th>工作</th>
                      <th><span className="sr-only">操作</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {upcoming.map((e) => (
                      <tr key={e.id} className="linked" onClick={() => setDialog(e)}>
                        <td>
                          {shortDate(e.date)} {dayName(e.date)}
                          {e.period !== "day" && <small>{PERIOD_LABELS[e.period].zh}</small>}
                        </td>
                        <td>
                          <span className="person-cell">
                            <Avatar name={e.employeeName} /> {e.employeeName}
                          </span>
                        </td>
                        <td>
                          {e.jobTitle}
                          {e.notes && <small>{e.notes}</small>}
                        </td>
                        <td className="cell-actions">
                          <button className="text">修改</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          ) : (
            <SiteProgressView site={site} view={tab} onChanged={notifyDataChanged} />
          )}
          </div>
        </section>
      </div>

      {dialog === "edit" && <SiteForm site={site} onClose={() => setDialog(null)} onSaved={saved} />}
      {dialog === "location" && <LocationForm site={site} onClose={() => setDialog(null)} onSaved={saved} />}
      {dialog === "schedule" && (
        <ScheduleForm draft={{ date: nzDate(), siteId: site.id }} onClose={() => setDialog(null)} onSaved={saved} />
      )}
      {dialog && typeof dialog === "object" && (
        <ScheduleForm draft={{ date: dialog.date }} entry={dialog} onClose={() => setDialog(null)} onSaved={saved} />
      )}
    </>
  );
}

function LocationForm({ site, onClose, onSaved }: { site: Site; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const location = parseLocation(text);

  async function save() {
    if (!location) return;
    setBusy(true);
    try {
      await api.setSiteLocation(site.id, { location, geofence: null, source: "pin" });
      onSaved();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <Modal title="设定工地位置" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <p className="muted">
          在电脑上打开 Google Maps，右键点工地位置，再点最上面的坐标就会复制，粘贴到这里。也可以粘贴浏览器地址栏里的完整链接。
        </p>
        <label>
          坐标或链接
          <input value={text} placeholder="-41.2686, 174.9512" onChange={(e) => setText(e.target.value)} />
        </label>
        {text.trim() && !location && (
          <p className="error">认不出新西兰境内的位置。手机分享的短链接（maps.app.goo.gl）里没有坐标，请复制坐标。</p>
        )}
        {location && (
          <p>
            <a href={`https://www.google.com/maps?q=${location.lat},${location.lng}`} target="_blank" rel="noreferrer">
              先在地图上核对 {location.lat}, {location.lng}
            </a>
          </p>
        )}
        <p className="muted small">工人进入这个位置 60 米内会自动记录到场。</p>
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" className="secondary" onClick={onClose}>
            取消
          </button>
          <button type="submit" disabled={busy || !location}>
            保存
          </button>
        </div>
      </form>
    </Modal>
  );
}

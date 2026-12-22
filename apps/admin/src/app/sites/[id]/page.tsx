"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  PERIOD_LABELS,
  addDays,
  nzDate,
  parseLocation,
  type PlanRow,
  type Site,
} from "@sparkytalk/shared";
import { Modal } from "@/components/Modal";
import { ScheduleForm } from "@/components/ScheduleForm";
import { SiteForm } from "@/components/SiteForm";
import { SiteProgressView } from "@/components/SiteProgressView";
import { api } from "@/lib/api";
import { askConfirm } from "@/lib/confirm";
import { errorText } from "@/lib/errors";
import { dayName, shortDate } from "@/lib/format";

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
  const [site, setSite] = useState<Site | null | undefined>(undefined);
  const [upcoming, setUpcoming] = useState<PlanRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"edit" | "location" | "schedule" | PlanRow | null>(null);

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

  const saved = () => {
    setDialog(null);
    load();
  };

  async function setArchived(archived: boolean) {
    const warning = upcoming.length ? `还有 ${upcoming.length} 个未来的安排不会自动取消。` : "";
    if (archived && !(await askConfirm(`归档这个工地？归档后不能再排班，可以随时恢复。${warning}`))) return;
    try {
      await api.updateSite(id, { archived });
      load();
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
      <Link href="/sites" className="muted small">
        ‹ 所有工地
      </Link>
      <div className="row page-head">
        <h1>
          {site.displayName} {site.archived && <span className="tag">已归档</span>}
        </h1>
        <div className="actions">
          <button className="secondary" onClick={() => void setArchived(!site.archived)}>
            {site.archived ? "恢复" : "归档"}
          </button>
          <button className="secondary" onClick={() => setDialog("edit")}>
            编辑
          </button>
          {!site.archived && <button onClick={() => setDialog("schedule")}>+ 安排工作</button>}
        </div>
      </div>
      {error && <p className="error">{error}</p>}

      <section className="card">
        <dl className="facts">
          <dt>地址</dt>
          <dd>{site.officialAddress ?? "—"}</dd>
          <dt>Lot / DP</dt>
          <dd>{site.legalDescription ?? "—"}</dd>
          <dt>别名</dt>
          <dd>{site.aliases.join("、") || "—"}</dd>
          <dt>面积</dt>
          <dd>{site.floorAreaM2 ? `${site.floorAreaM2} m²` : "—"}</dd>
          <dt>位置</dt>
          <dd>
            {site.location ? (
              <a
                href={`https://www.google.com/maps?q=${site.location.lat},${site.location.lng}`}
                target="_blank"
                rel="noreferrer"
              >
                在地图上查看
              </a>
            ) : (
              "未设定（工人第一次到场时会自动设定）"
            )}
            {site.locationSource && <span className="muted">（{SOURCE_LABEL[site.locationSource]}）</span>}{" "}
            <button className="link" onClick={() => setDialog("location")}>
              {site.location ? "修改" : "现在设定"}
            </button>
          </dd>
        </dl>
      </section>

      <section className="card">
        <h2>未来 4 周的安排</h2>
        {upcoming.length === 0 && <p className="muted">还没有安排。</p>}
        <ul className="plain">
          {upcoming.map((e) => (
            <li key={e.id}>
              <button className="line" onClick={() => setDialog(e)}>
                <span>
                  {shortDate(e.date)} {dayName(e.date)}
                  {e.period !== "day" && ` ${PERIOD_LABELS[e.period].zh}`}
                </span>
                <b>{e.employeeName}</b>
                <span>
                  {e.jobTitle}
                  {e.notes && <span className="muted"> · {e.notes}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>进度</h2>
        <SiteProgressView site={site} onChanged={load} />
      </section>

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

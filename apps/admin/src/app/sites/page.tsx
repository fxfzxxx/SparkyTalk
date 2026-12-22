"use client";

import { FileUp, MapPin, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { SiteRow } from "@sparkytalk/shared";
import { BlueprintUpload } from "@/components/BlueprintUpload";
import { Modal } from "@/components/Modal";
import { SiteForm } from "@/components/SiteForm";
import { Badge, Empty, PageHead, ProgressBar, siteColor } from "@/components/ui";
import { api } from "@/lib/api";
import { errorText } from "@/lib/errors";
import { notifyDataChanged, useDataChanged } from "@/lib/events";

export default function SitesPage() {
  const router = useRouter();
  const [sites, setSites] = useState<SiteRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [archived, setArchived] = useState(false);
  const [creating, setCreating] = useState<"form" | "blueprint" | null>(null);
  const load = useCallback(() => {
    api
      .sites()
      .then((s) => {
        setSites(s);
        setError(null);
      })
      .catch((err) => setError(errorText(err)));
  }, []);
  useEffect(load, [load]);
  useDataChanged(load);

  const q = query.trim().toLowerCase();
  const shown = (sites ?? []).filter(
    (s) =>
      s.archived === archived &&
      [s.displayName, s.officialAddress, s.legalDescription, ...s.aliases].some((t) => t?.toLowerCase().includes(q)),
  );

  const count = (value: boolean) => sites?.filter((s) => s.archived === value).length ?? 0;

  return (
    <>
      <PageHead title="工地">
        <button className="secondary" onClick={() => setCreating("blueprint")}>
          <FileUp size={16} /> 从蓝图创建
        </button>
        <button onClick={() => setCreating("form")}>
          <Plus size={16} /> 新建工地
        </button>
      </PageHead>
      {error && <p className="error">{error}</p>}
      <section className="card flush">
        <div className="toolbar">
          <div className="tabs">
            <button aria-pressed={!archived} onClick={() => setArchived(false)}>
              进行中 <span>{count(false)}</span>
            </button>
            <button aria-pressed={archived} onClick={() => setArchived(true)}>
              已归档 <span>{count(true)}</span>
            </button>
          </div>
          <label className="filter">
            <Search size={15} aria-hidden />
            <input
              type="search"
              aria-label="筛选工地"
              placeholder="按名称、地址或别名筛选"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
        </div>
        {sites && shown.length === 0 && (
          <Empty title={q ? "没有找到匹配的工地" : archived ? "没有归档的工地" : "还没有工地"}>
            {!q && !archived && "点右上角「新建工地」，或者用蓝图自动生成房间。"}
          </Empty>
        )}
        {shown.length > 0 && (
          <div className="scroll-x">
            <table className="list">
              <thead>
                <tr>
                  <th>工地</th>
                  <th>地址</th>
                  <th>房间</th>
                  <th>进度</th>
                  <th>定位</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((s) => (
                  <tr key={s.id} className="linked" onClick={() => router.push(`/sites/${s.id}`)}>
                    <td>
                      <span className="site-name">
                        <i className={siteColor(s.id)} aria-hidden />
                        <Link href={`/sites/${s.id}`} onClick={(e) => e.stopPropagation()}>
                          {s.displayName}
                        </Link>
                      </span>
                    </td>
                    <td className="clip">{s.officialAddress ?? s.legalDescription ?? <span className="muted">未填写</span>}</td>
                    <td>{s.levels.reduce((n, l) => n + l.rooms.length, 0)}</td>
                    <td>
                      <ProgressBar {...s.progress} />
                    </td>
                    <td>
                      {s.location ? (
                        <span className="with-icon muted">
                          <MapPin size={14} aria-hidden /> 已定位
                        </span>
                      ) : (
                        <Badge tone="warn">未定位</Badge>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {creating === "blueprint" && (
        <Modal title="从蓝图创建工地" onClose={() => setCreating(null)}>
          <BlueprintUpload
            onCreated={() => {
              setCreating(null);
              notifyDataChanged();
            }}
          />
        </Modal>
      )}
      {creating === "form" && (
        <SiteForm onClose={() => setCreating(null)} onSaved={(id) => router.push(`/sites/${id}`)} />
      )}
    </>
  );
}

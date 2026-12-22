"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { Site } from "@sparkytalk/shared";
import { BlueprintUpload } from "@/components/BlueprintUpload";
import { SiteForm } from "@/components/SiteForm";
import { api } from "@/lib/api";
import { errorText } from "@/lib/errors";

export default function SitesPage() {
  const router = useRouter();
  const [sites, setSites] = useState<Site[] | null>(null);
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

  const q = query.trim().toLowerCase();
  const shown = (sites ?? []).filter(
    (s) =>
      s.archived === archived &&
      [s.displayName, s.officialAddress, s.legalDescription, ...s.aliases].some((t) => t?.toLowerCase().includes(q)),
  );

  return (
    <>
      <div className="row page-head">
        <h1>工地</h1>
        <div className="actions">
          <button className="secondary" onClick={() => setCreating(creating === "blueprint" ? null : "blueprint")}>
            从蓝图创建
          </button>
          <button onClick={() => setCreating("form")}>+ 新建工地</button>
        </div>
      </div>
      {creating === "blueprint" && (
        <BlueprintUpload
          onCreated={() => {
            setCreating(null);
            load();
          }}
        />
      )}
      <div className="row filters">
        <input
          type="search"
          aria-label="搜索工地"
          placeholder="搜索名称、地址或别名"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="tabs">
          <button className={archived ? "" : "on"} aria-pressed={!archived} onClick={() => setArchived(false)}>
            进行中
          </button>
          <button className={archived ? "on" : ""} aria-pressed={archived} onClick={() => setArchived(true)}>
            已归档
          </button>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {sites && shown.length === 0 && (
        <p className="card muted">
          {q ? "没有找到匹配的工地。" : archived ? "没有归档的工地。" : "还没有工地，点右上角新建一个。"}
        </p>
      )}
      <div className="site-grid">
        {shown.map((s) => (
          <Link key={s.id} href={`/sites/${s.id}`} className="card site-card">
            <h3>{s.displayName}</h3>
            <p className="muted">{s.officialAddress ?? s.legalDescription ?? "没有正式地址"}</p>
            <p className="small">
              {s.levels.length} 层 · {s.levels.reduce((n, l) => n + l.rooms.length, 0)} 个房间
              {!s.location && <span className="tag warn">未定位</span>}
            </p>
          </Link>
        ))}
      </div>
      {creating === "form" && (
        <SiteForm onClose={() => setCreating(null)} onSaved={(id) => router.push(`/sites/${id}`)} />
      )}
    </>
  );
}

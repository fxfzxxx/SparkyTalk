"use client";

import { Building2, Search } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ROLE_LABELS } from "@sparkytalk/shared";
import { Avatar } from "./Avatar";
import { useOverview } from "./Overview";

/** Finds sites and people by name, address or alias from any page. */
export function GlobalSearch() {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [shortcut, setShortcut] = useState("Ctrl K");
  const input = useRef<HTMLInputElement>(null);
  const data = useOverview();

  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform)) setShortcut("⌘K");
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const q = query.trim().toLowerCase();
  const has = (...texts: (string | null)[]) => texts.some((t) => t?.toLowerCase().includes(q));
  const sites = data?.sites.filter((s) => has(s.displayName, s.officialAddress, s.legalDescription, ...s.aliases)).slice(0, 6) ?? [];
  const staff = data?.staff.filter((p) => p.active && has(p.name, p.phone, ...p.aliases)).slice(0, 5) ?? [];
  const close = () => {
    setOpen(false);
    setQuery("");
  };

  return (
    <div
      className="search"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
    >
      <Search size={16} aria-hidden />
      <input
        type="search"
        aria-label="搜索工地或员工"
        placeholder="搜索工地、地址或员工"
        value={query}
        ref={input}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
      />
      <kbd aria-hidden>{shortcut}</kbd>
      {open && q && data && (
        <div className="popover">
          {sites.length > 0 && <h4>工地</h4>}
          {sites.map((s) => (
            <Link key={s.id} href={`/sites/${s.id}`} onClick={close}>
              <Building2 size={16} aria-hidden />
              <span>
                {s.displayName}
                <small>{s.officialAddress ?? s.legalDescription}</small>
              </span>
            </Link>
          ))}
          {staff.length > 0 && <h4>员工</h4>}
          {staff.map((p) => (
            <Link key={p.id} href="/employees" onClick={close}>
              <Avatar name={p.name} />
              <span>
                {p.name}
                <small>{ROLE_LABELS[p.role].zh}</small>
              </span>
            </Link>
          ))}
          {sites.length + staff.length === 0 && <p className="muted">没有找到「{query.trim()}」</p>}
        </div>
      )}
    </div>
  );
}

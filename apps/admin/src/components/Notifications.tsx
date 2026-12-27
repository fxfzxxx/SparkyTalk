"use client";

import { ATTENTION_LABEL } from "@sparkytalk/shared";
import { Bell } from "lucide-react";
import Link from "next/link";
import { attentionHref } from "@/lib/attention";
import { useState } from "react";
import { useOverview } from "./Overview";

/** Bell with today's items that need the owner. */
export function Notifications() {
  const items = useOverview()?.attention ?? [];
  const [open, setOpen] = useState(false);
  return (
    <div
      className="bell"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
    >
      <button
        className="round white"
        aria-label={`今天的提醒，${items.length} 条`}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Bell size={18} aria-hidden />
        {items.length > 0 && <i aria-hidden />}
      </button>
      {open && (
        <div className="popover">
          <h4>今天的提醒</h4>
          {items.map((i) => (
            <Link key={i.id} href={attentionHref(i)} onClick={() => setOpen(false)}>
              <i className={`dot ${i.level}`} aria-hidden />
              <span>
                {i.title}：{ATTENTION_LABEL[i.kind]}
                <small>{i.reason}</small>
              </span>
            </Link>
          ))}
          {items.length === 0 && <p className="muted">今天没有需要处理的事</p>}
        </div>
      )}
    </div>
  );
}

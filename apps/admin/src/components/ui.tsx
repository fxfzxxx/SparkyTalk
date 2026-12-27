"use client";

import { siteColorIndex } from "@sparkytalk/shared";
import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { useCountUp, useSlidingPill } from "@/lib/motion";
import { Avatar } from "./Avatar";
import { GlobalSearch } from "./GlobalSearch";
import { Notifications } from "./Notifications";

export { Avatar };

/** Class c0–c7 in globals.css (the same values as SITE_COLORS). */
export const siteColor = (siteId: string) => `c${siteColorIndex(siteId)}`;

export type Tone = "neutral" | "good" | "warn" | "info" | "bad";

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

/** Top of a page: title on the left; search, notifications and the page's actions on the right. */
export function PageHead({
  title,
  crumb,
  meta,
  extra,
  children,
}: {
  title: ReactNode;
  crumb?: { href: string; label: string };
  meta?: ReactNode;
  /** Shown right next to the title. */
  extra?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="page-head">
      <div className="page-title">
        {crumb && (
          <Link className="round white" href={crumb.href} aria-label={`返回${crumb.label}`}>
            <ArrowLeft size={18} aria-hidden />
          </Link>
        )}
        <div>
          <h1>{title}</h1>
          {meta && <div className="page-meta">{meta}</div>}
        </div>
        {extra}
      </div>
      <div className="actions">
        <GlobalSearch />
        <Notifications />
        {children}
      </div>
    </header>
  );
}

/** Row of buttons with `aria-pressed`; the black pill slides to the pressed one. */
export function Tabs({ children }: { children: ReactNode }) {
  return (
    <div className="tabs pill-track" ref={useSlidingPill<HTMLDivElement>()}>
      {children}
    </div>
  );
}

/** A number that counts up to its value. */
export function Count({ value }: { value: number }) {
  return <>{useCountUp(value)}</>;
}

export function ProgressBar({ done, total }: { done: number; total: number }) {
  const percent = total ? Math.round((done / total) * 100) : 0;
  return (
    <span className="bar-wrap">
      <span className="bar" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
        <span style={{ width: `${percent}%` }} />
      </span>
      <span className="bar-label">{percent}%</span>
    </span>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <b>{title}</b>
      {children && <p>{children}</p>}
    </div>
  );
}

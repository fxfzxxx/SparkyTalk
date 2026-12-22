import Link from "next/link";
import type { ReactNode } from "react";

const hash = (text: string) => [...text].reduce((h, c) => (h * 31 + c.codePointAt(0)!) >>> 0, 7);

const COLORS = 8;
const colorOf = new Map<string, number>();

/**
 * The same site has the same colour on every screen (classes c0–c7 in globals.css).
 * Starts from a hash of the id and moves on if another site already has that colour.
 */
export function siteColor(siteId: string) {
  let color = colorOf.get(siteId);
  if (color === undefined) {
    const first = hash(siteId) % COLORS;
    const taken = new Set(colorOf.values());
    color = first;
    for (let i = 0; i < COLORS && taken.has(color); i++) color = (first + i + 1) % COLORS;
    if (taken.size === COLORS) color = first;
    colorOf.set(siteId, color);
  }
  return `c${color}`;
}

/** "Mike Brown" → MB, "张伟" → 伟. */
function initials(name: string) {
  const words = name.trim().split(/\s+/);
  if (/\p{Script=Han}/u.test(name)) return [...name.trim()].at(-1)!;
  return (words[0]![0]! + (words.length > 1 ? words.at(-1)![0]! : "")).toUpperCase();
}

export function Avatar({ name }: { name: string }) {
  return (
    <span className="avatar" aria-hidden>
      {initials(name)}
    </span>
  );
}

export type Tone = "neutral" | "good" | "warn" | "info" | "bad";

export function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

/** Title bar of a page: optional breadcrumb, title with extras, actions on the right. */
export function PageHead({
  title,
  crumb,
  meta,
  children,
}: {
  title: ReactNode;
  crumb?: { href: string; label: string };
  meta?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="page-head">
      <div>
        {crumb && (
          <nav className="crumb" aria-label="上级页面">
            <Link href={crumb.href}>{crumb.label}</Link> /
          </nav>
        )}
        <h1>{title}</h1>
        {meta && <div className="page-meta">{meta}</div>}
      </div>
      <div className="actions">{children}</div>
    </header>
  );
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

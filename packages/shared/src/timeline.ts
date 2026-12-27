import type { VisitRow } from "./api-client";
import { NZ_TIME_ZONE } from "./dates";

export interface Stay {
  siteId: string;
  siteName: string;
  /** Minutes after midnight, New Zealand time. */
  start: number;
  /** null while the person is still there (or never checked out). */
  end: number | null;
}

/** Minutes after midnight in New Zealand. */
export function nzMinutes(at: Date): number {
  const [h, m] = at
    .toLocaleTimeString("en-GB", { timeZone: NZ_TIME_ZONE, hour: "2-digit", minute: "2-digit" })
    .split(":")
    .map(Number) as [number, number];
  return (h % 24) * 60 + m;
}

export const clock = (minutes: number) =>
  `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;

/** Pairs a day's arrivals and departures (in time order) into stays. */
export function toStays(visits: Pick<VisitRow, "siteId" | "siteName" | "type" | "at">[]): Stay[] {
  const stays: Stay[] = [];
  for (const v of visits) {
    const at = nzMinutes(new Date(v.at));
    const open = stays.at(-1)?.end === null ? stays.at(-1)! : null;
    if (v.type === "enter" || v.type === "manual_checkin") {
      if (open?.siteId === v.siteId) continue; // geofence and manual check-in for the same arrival
      if (open) open.end = at; // left without a departure event
      stays.push({ siteId: v.siteId, siteName: v.siteName, start: at, end: null });
    } else if (open?.siteId === v.siteId) {
      open.end = at;
    }
  }
  return stays;
}

import type { SchedulePeriod } from "@sparkytalk/shared";

export interface PlannedSlot {
  id: string;
  period: SchedulePeriod;
}

/**
 * What happens to a worker's planned entries when part of their day is re-planned.
 * An all-day entry keeps its other half: sending someone elsewhere in the afternoon
 * must not wipe out their morning.
 */
export function splitPlan(entries: PlannedSlot[], period: SchedulePeriod) {
  const moved: string[] = [];
  const shrunk: PlannedSlot[] = [];
  for (const e of entries) {
    if (period === "day" || e.period === period) moved.push(e.id);
    else if (e.period === "day") shrunk.push({ id: e.id, period: period === "am" ? "pm" : "am" });
  }
  return { moved, shrunk };
}

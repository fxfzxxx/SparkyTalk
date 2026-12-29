import { describe, expect, it } from "vitest";
import { attentionItems } from "./attention";
import { nzTime } from "./dates";
import { materialStock, stockText, uncounted, type MaterialMove, type MaterialRecord } from "./materials";
import { withPendingMaterials } from "./outbox";
import { buildWorkReport, describeWork, sumMaterials, totalMinutes, type WorkEvent } from "./report";

const at = (date: string, time: string) => nzTime(date, time).toISOString();
let n = 0;
const rec = (move: MaterialMove, when: string, quantity: number, over: Partial<MaterialRecord> = {}): MaterialRecord => ({
  id: `r${++n}`,
  siteId: "a",
  employeeId: "z",
  employeeName: "z",
  move,
  at: when,
  placeId: null,
  lines: [{ name: "1.5 线", unit: "米", quantity }],
  ...over,
});
const only = (records: MaterialRecord[]) => materialStock(records).stock[0]!;

describe("material stock", () => {
  it("works out what was used from what came and what is left, with several people", () => {
    const s = only([
      rec("brought", at("2026-10-05", "07:00"), 100),
      rec("brought", at("2026-10-05", "07:30"), 50, { employeeId: "m" }),
      rec("taken_back", at("2026-10-05", "16:00"), 20),
      rec("left_on_site", at("2026-10-05", "16:10"), 40, { employeeId: "m" }),
    ]);
    expect(s).toMatchObject({ brought: 150, takenBack: 20, onSite: 40, used: 90, uncountedSince: null });
    expect(stockText(s)).toBe("带来 150 米，用了 90 米，带走 20 米，工地剩 40 米");
  });

  it("doesn't guess before anyone has counted, and carries the rest over", () => {
    const day1 = [rec("brought", at("2026-10-05", "07:00"), 100)];
    expect(only(day1)).toMatchObject({ used: 0, onSite: 100 });
    expect(uncounted(materialStock(day1).stock)).toEqual({ count: 1, since: at("2026-10-05", "07:00") });
    const day2 = [...day1, rec("left_on_site", at("2026-10-05", "16:00"), 30), rec("brought", at("2026-10-06", "07:00"), 100)];
    expect(only(day2)).toMatchObject({ used: 70, onSite: 130 });
    // Sent late by a phone without signal: the time it happened counts, not the order it arrived.
    expect(only([...day2].reverse())).toEqual(only(day2));
    expect(stockText(only([rec("left_on_site", at("2026-10-05", "16:00"), 5)]))).toContain("剩的比带来的多 5 米");
    // Never a negative use: that would hide what was really used elsewhere.
    expect(only([rec("left_on_site", at("2026-10-05", "16:00"), 5)])).toMatchObject({ used: 0, unrecorded: 5, onSite: 5 });
    expect(only([...day2.slice(0, 2), rec("left_on_site", at("2026-10-05", "17:00"), 120)])).toMatchObject({ used: 0, unrecorded: 20 });
    const corrected = [...day2, rec("taken_back", at("2026-10-06", "16:00"), 0)];
    expect(only(corrected)).toMatchObject({ used: 200, onSite: 0, uncountedSince: null });
  });

  it("shows records waiting on the phone, and hides ones being deleted", () => {
    const saved = rec("brought", at("2026-10-05", "07:00"), 100);
    const base = { userId: "u", userName: "张伟", at: at("2026-10-05", "16:00"), tries: 0 };
    const shown = withPendingMaterials("a", [saved], [
      { ...base, id: "p1", record: { kind: "materials", siteId: "a", move: "left_on_site", placeId: null, lines: [{ materialId: null, name: "1.5 线", unit: "米", quantity: 25 }] } },
      { ...base, id: "p2", record: { kind: "materials", siteId: "b", move: "brought", placeId: null, lines: [] } },
    ]);
    expect(shown.map((r) => r.id)).toEqual(["p1", saved.id]);
    expect(only(shown).used).toBe(75);
    expect(withPendingMaterials("a", shown, [{ ...base, id: "p3", record: { kind: "materials-delete", siteId: "a", recordId: "p1" } }])).toEqual([saved]);
  });
});

describe("work report", () => {
  const visit = (employeeId: string, siteId: string, type: "enter" | "exit", when: string) => ({ employeeId, siteId, type, at: when });
  const work = (employeeId: string, name: string, status: WorkEvent["status"], when: string): WorkEvent => ({
    employeeId,
    siteId: "a",
    at: when,
    targetId: name,
    level: "一楼",
    name,
    stage: "rough_in",
    status,
  });
  const base = { from: "2026-10-05", to: "2026-10-06", people: [], sites: [], visits: [], work: [], notes: [], materials: [] };

  it("adds up hours, leaving out stays without a check-out", () => {
    const report = buildWorkReport({
      ...base,
      now: nzTime("2026-10-06", "10:00"),
      visits: [
        visit("z", "a", "enter", at("2026-10-04", "08:00")), // outside the period
        visit("z", "a", "exit", at("2026-10-04", "12:00")),
        visit("z", "a", "enter", at("2026-10-05", "08:00")),
        visit("z", "a", "exit", at("2026-10-05", "12:30")),
        visit("m", "a", "enter", at("2026-10-05", "08:00")), // forgot to check out
        visit("m", "b", "enter", at("2026-10-06", "09:00")), // still there
      ],
    });
    expect(report.stays.map((s) => [s.employeeId, s.siteId, s.minutes])).toEqual([["z", "a", 270], ["m", "a", null], ["m", "b", 60]]);
    expect(totalMinutes(report.stays)).toBe(330);
  });

  it("counts each room once, for whoever finished it", () => {
    const report = buildWorkReport({
      ...base,
      work: [
        work("z", "厨房", "in_progress", at("2026-10-05", "09:00")),
        work("m", "厨房", "done", at("2026-10-05", "15:00")),
        work("z", "客厅", "done", at("2026-10-05", "15:00")),
        work("z", "客厅", "not_started", at("2026-10-05", "15:01")), // undone again
        work("z", "车库", "done", at("2026-10-07", "09:00")), // after the period
      ],
    });
    expect(report.work.map((w) => [w.employeeId, w.name, w.status])).toEqual([["m", "厨房", "done"]]);
    expect(describeWork(report.work)).toEqual([{ label: "拉线", text: "一楼：厨房", count: 1 }]);
  });

  it("books material use on the day it was counted, with stock from before the period", () => {
    const report = buildWorkReport({
      ...base,
      materials: [
        rec("brought", at("2026-10-01", "07:00"), 100),
        rec("left_on_site", at("2026-10-05", "16:00"), 30),
        rec("left_on_site", at("2026-10-06", "16:00"), 10, { employeeId: "m" }),
        rec("left_on_site", at("2026-10-09", "16:00"), 0),
      ],
    });
    expect(report.uses.map((u) => [u.date, u.quantity])).toEqual([["2026-10-05", 70], ["2026-10-06", 20]]);
    expect(sumMaterials(report.uses)).toEqual([{ name: "1.5 线", unit: "米", quantity: 90 }]);
    expect(report.stock[0]).toMatchObject({ siteId: "a", onSite: 10 });
    expect(report.moves.every((m) => m.date >= base.from)).toBe(true);
  });
});

describe("leftovers reminder", () => {
  const today = "2026-10-05";
  const site = { id: "a", displayName: "A", location: { lat: 0, lng: 0 }, archived: false } as never;
  const items = (since: string, visits: [string, "enter" | "exit", string][]) =>
    attentionItems({
      date: today,
      plan: [],
      staff: [],
      sites: [{ ...(site as object), uncounted: { count: 2, since } } as never],
      visits: visits.map(([employeeId, type, time]) => ({ employeeId, employeeName: "", siteId: "a", siteName: "A", type, at: at(today, time) })),
      now: nzTime(today, "17:00"),
    }).filter((i) => i.kind === "leftovers").length;

  it("waits until everyone has left the site", () => {
    const since = at(today, "07:30");
    expect(items(since, [])).toBe(0); // loaded in the morning, not there yet
    expect(items(since, [["z", "enter", "08:00"], ["m", "enter", "08:00"], ["z", "exit", "15:00"]])).toBe(0);
    expect(items(since, [["z", "enter", "08:00"], ["z", "exit", "15:00"]])).toBe(1);
    expect(items(at("2026-10-04", "07:30"), [])).toBe(1);
  });
});

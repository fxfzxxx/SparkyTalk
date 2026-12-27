import { describe, expect, it, vi } from "vitest";
import { ApiError, type ApiClient } from "./api-client";
import { createOutbox, withPendingProgress, withPendingVisits, type OutboxEntry, type OutboxRecord } from "./outbox";
import { toStays } from "./timeline";

const visit = (siteId: string, type: "manual_checkin" | "manual_checkout"): OutboxRecord => ({
  kind: "visit",
  siteId,
  siteName: siteId,
  type,
  location: null,
});

function setup(saved: OutboxEntry[] = []) {
  let stored = saved;
  let n = 0;
  const state = { user: { id: "u1", name: "张伟" } as { id: string; name: string } | null };
  const recordVisit = vi.fn(async (_: { siteId: string; id?: string }): Promise<unknown> => ({}));
  const setSiteLocation = vi.fn(async (): Promise<unknown> => ({}));
  const onSent = vi.fn();
  const outbox = createOutbox({
    api: { recordVisit, setSiteLocation } as unknown as ApiClient,
    user: () => state.user,
    newId: () => `e${++n}`,
    load: () => stored,
    save: (e) => (stored = e),
    onSent,
  });
  return { outbox, recordVisit, setSiteLocation, onSent, state, stored: () => stored };
}

describe("outbox", () => {
  it("keeps records while offline and sends them in order, with the same id, later", async () => {
    const t = setup();
    t.recordVisit.mockRejectedValue(new TypeError("Network request failed"));
    t.outbox.add(visit("a", "manual_checkin"));
    t.outbox.add(visit("a", "manual_checkout"));
    await t.outbox.flush();
    expect(t.stored().map((e) => e.id)).toEqual(["e1", "e2"]);

    // The app was closed and opened again.
    const again = setup(t.stored());
    await again.outbox.flush();
    expect(again.recordVisit.mock.calls.map(([v]) => v.id)).toEqual(["e1", "e2"]);
    expect(again.onSent).toHaveBeenCalledTimes(2);
    expect(again.stored()).toEqual([]);
  });

  it("sends a record added while another is on its way", async () => {
    const t = setup();
    t.outbox.add(visit("a", "manual_checkin"));
    t.outbox.add(visit("b", "manual_checkin"));
    await t.outbox.flush();
    expect(t.recordVisit).toHaveBeenCalledTimes(2);
    expect(t.stored()).toEqual([]);
  });

  it("sets a refused record aside without holding up the rest", async () => {
    const t = setup();
    t.recordVisit.mockRejectedValueOnce(new ApiError(404, { error: "not_found" }));
    t.outbox.add(visit("gone", "manual_checkin"));
    t.outbox.add(visit("b", "manual_checkin"));
    await t.outbox.flush();
    expect(t.stored()).toMatchObject([{ id: "e1", problem: expect.stringContaining("找不到") }]);
    t.outbox.dismiss("e1");
    expect(t.stored()).toEqual([]);
  });

  it("gives up on a record that keeps crashing the server", async () => {
    const t = setup();
    t.recordVisit.mockRejectedValue(new ApiError(500, null));
    t.outbox.add(visit("a", "manual_checkin"));
    for (let i = 0; i < 6; i++) await t.outbox.flush();
    expect(t.stored()[0]!.problem).toBeTruthy();
  });

  it("never sends one person's records as someone else", async () => {
    const t = setup();
    t.recordVisit.mockRejectedValueOnce(new ApiError(401, null));
    t.outbox.add(visit("a", "manual_checkin"));
    await t.outbox.flush();
    t.state.user = { id: "u2", name: "Mike" };
    await t.outbox.flush();
    expect(t.recordVisit).toHaveBeenCalledTimes(1);
    t.state.user = { id: "u1", name: "张伟" };
    await t.outbox.flush();
    expect(t.stored()).toEqual([]);
  });
});

describe("pending records on screen", () => {
  const entry = (record: OutboxRecord, at: string, id = at): OutboxEntry => ({ id, userId: "u1", userName: "张伟", at, tries: 0, record });

  it("shows waiting arrivals and departures, once", () => {
    const entries = [
      entry(visit("a", "manual_checkin"), "2026-10-04T19:00:00.000Z"), // 8:00 on 5 October in Auckland
      entry(visit("a", "manual_checkout"), "2026-10-04T23:30:00.000Z"),
      entry(visit("a", "manual_checkin"), "2026-10-05T19:00:00.000Z"), // the next day
    ];
    const visits = withPendingVisits("2026-10-05", [], entries);
    expect(toStays(visits)).toEqual([{ siteId: "a", siteName: "a", start: 480, end: 750 }]);
    expect(withPendingVisits("2026-10-05", visits, entries)).toHaveLength(2);
  });

  it("lays progress and notes over the server's data", () => {
    const data = { rooms: [{ roomId: "r1", stage: "rough_in" as const, status: "not_started" as const, remainingDays: null }], notes: [] };
    const result = withPendingProgress("a", data, [
      entry({ kind: "progress", siteId: "a", updates: [{ roomId: "r1", stage: "rough_in", status: "done" }] }, "2026-10-05T00:00:00.000Z"),
      entry({ kind: "note", siteId: "a", note: "灯没到" }, "2026-10-05T00:01:00.000Z"),
      entry({ kind: "note", siteId: "b", note: "别的工地" }, "2026-10-05T00:02:00.000Z"),
    ]);
    expect(result.rooms).toEqual([{ roomId: "r1", stage: "rough_in", status: "done", remainingDays: null }]);
    expect(result.notes.map((n) => n.note)).toEqual(["灯没到"]);
  });
});

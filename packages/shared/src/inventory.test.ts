import { describe, expect, it } from "vitest";
import {
  RecordStockInput,
  buildInventory,
  countResult,
  defaultPlace,
  expectedAt,
  materialInventory,
  stockHistory,
  stockMove,
  stockState,
  type StockEvent,
  type StockPlace,
} from "./inventory";

let n = 0;
const when = (hour: number) => new Date(Date.UTC(2026, 9, 5, hour)).toISOString();
const ev = (kind: StockEvent["kind"], hour: number, quantity: number, placeId = "w"): StockEvent => ({
  id: `e${++n}`, materialId: "m", placeId, kind, quantity, at: when(hour), employeeName: "z", site: null, otherPlaceId: null, note: null,
});
const material = { id: "m", name: "1.5 线", unit: "米", active: true, minQuantity: 100 };
const place = (id: string, over: Partial<StockPlace> = {}): StockPlace => ({
  id, name: id, kind: "van", employeeId: null, employeeName: null, active: true, ...over,
});
const places = [place("w", { kind: "warehouse" }), place("v1", { employeeId: "zhang" })];

describe("inventory", () => {
  it("follows deliveries, sites and counts in time order", () => {
    const events = [ev("count", 1, 500), ev("out", 2, 200), ev("in", 3, 100), ev("back", 4, 62.5), ev("count", 5, 450), ev("out", 6, 50)];
    const { quantity, entries } = stockHistory([...events].reverse());
    expect(quantity).toBe(400);
    expect(entries.map((e) => [e.after, e.change])).toEqual([[400, -50], [450, -12.5], [462.5, 62.5], [400, 100], [300, -200], [500, null]]);
  });

  it("says nothing before the first count or delivery", () => {
    expect(stockHistory([ev("out", 1, 200)]).quantity).toBeNull();
    expect(stockHistory([ev("out", 1, 200), ev("in", 2, 300)]).quantity).toBe(300);
    expect(stockHistory([ev("in", 1, 10), ev("out", 2, 30)]).quantity).toBe(-20);
  });

  it("keeps the warehouse and vans apart and adds them up", () => {
    const events = [ev("count", 1, 300), ev("moved_out", 2, 100), ev("moved_in", 2, 100, "v1"), ev("out", 3, 40, "v1"), ev("count", 4, 55, "v1")];
    const m = materialInventory(material, places, events);
    expect(m).toMatchObject({ quantity: 255, places: [{ placeId: "w", quantity: 200 }, { placeId: "v1", quantity: 55 }] });
    expect(m.entries[0]).toMatchObject({ kind: "count", change: -5 });
    expect(materialInventory(material, places, []).quantity).toBeNull();
    // A van that is no longer used doesn't count.
    expect(materialInventory(material, [places[0]!, { ...places[1]!, active: false }], events).quantity).toBe(200);
  });

  it("knows whose van materials come from", () => {
    expect(defaultPlace(places, "zhang")?.id).toBe("v1");
    expect(defaultPlace(places, "mike")?.id).toBe("w");
    expect(stockMove({ move: "brought", placeId: "w" })).toBe("out");
    expect(stockMove({ move: "brought", placeId: null })).toBeNull();
    expect(stockMove({ move: "left_on_site", placeId: null })).toBeNull();
    expect(stockMove({ move: "taken_back", placeId: "w" })).toBe("back");
  });

  it("tells when to buy more", () => {
    const state = (quantity: number | null, minQuantity: number | null = 100) =>
      stockState({ ...material, minQuantity, quantity, places: quantity === null ? [] : [{ placeId: "w", quantity }] });
    expect([null, -1, 100, 101].map((q) => state(q))).toEqual(["unknown", "off", "restock", "ok"]);
    expect([0, 1].map((q) => state(q, null))).toEqual(["restock", "unset"]);
  });

  it("compares a count with what should be there, in a van or on a site", () => {
    const line = { name: "1.5 线", unit: "米", quantity: 80 };
    const inventory = buildInventory({
      materials: [material],
      places,
      events: [ev("count", 1, 300, "v1")],
      records: [{ id: "r", siteId: "s", employeeId: "z", employeeName: "z", move: "brought", at: when(2), placeId: "v1", lines: [line] }],
      sites: [{ id: "s", name: "S" }, { id: "t", name: "T" }],
    });
    expect(inventory.sites).toEqual([{ siteId: "s", name: "S", lastCount: null, lines: [{ ...line, uncounted: true }] }]);
    expect(inventory.places.map((p) => p.lastCount)).toEqual([null, when(1)]);
    expect(expectedAt({ placeId: null, siteId: "s" }, inventory)).toMatchObject([{ quantity: 80 }]);
    const van = expectedAt({ placeId: "v1", siteId: null }, inventory);
    expect(countResult([{ ...line, quantity: 280 }, { name: "开关", unit: "个", quantity: 2 }], van)).toEqual([
      { name: "1.5 线", unit: "米", counted: 280, expected: 300 },
      { name: "开关", unit: "个", counted: 2, expected: null },
    ]);
  });

  it("checks deliveries, moves and counts", () => {
    const [placeId, other] = [crypto.randomUUID(), crypto.randomUUID()];
    const ok = (input: object, quantity = 1) =>
      RecordStockInput.safeParse({ placeId, ...input, lines: [{ materialId: null, name: "x", unit: "个", quantity }] }).success;
    expect([ok({ kind: "count" }, 0), ok({ kind: "in" }, 0), ok({ kind: "in" })]).toEqual([true, false, true]);
    expect([ok({ kind: "in", fromPlaceId: other }), ok({ kind: "in", fromPlaceId: placeId }), ok({ kind: "count", fromPlaceId: other })]).toEqual([true, false, false]);
  });
});

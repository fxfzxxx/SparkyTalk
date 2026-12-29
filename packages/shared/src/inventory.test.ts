import { describe, expect, it } from "vitest";
import { RecordStockInput, stockHistory, stockMove, stockState, type StockEvent } from "./inventory";

let n = 0;
const ev = (kind: StockEvent["kind"], hour: number, quantity: number): StockEvent => ({
  id: `e${++n}`, kind, quantity, at: new Date(Date.UTC(2026, 9, 5, hour)).toISOString(), employeeName: "z", site: null, note: null,
});
const item = { id: "m", name: "1.5 线", unit: "米", active: true, minQuantity: 100 };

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

  it("only takes what came from the stock", () => {
    expect(stockMove({ move: "brought", fromStock: true })).toBe("out");
    expect(stockMove({ move: "brought", fromStock: false })).toBeNull();
    expect(stockMove({ move: "left_on_site", fromStock: true })).toBeNull();
    expect(stockMove({ move: "taken_back", fromStock: true })).toBe("back");
  });

  it("tells when to buy more", () => {
    expect([null, -1, 100, 101].map((quantity) => stockState({ ...item, quantity }))).toEqual(["unknown", "off", "restock", "ok"]);
    expect([0, 1].map((quantity) => stockState({ ...item, minQuantity: null, quantity }))).toEqual(["restock", "unset"]);
  });

  it("takes zero for a count, not for a delivery", () => {
    const lines = [{ materialId: null, name: "x", unit: "个", quantity: 0 }];
    expect(RecordStockInput.safeParse({ kind: "count", lines }).success).toBe(true);
    expect(RecordStockInput.safeParse({ kind: "in", lines }).success).toBe(false);
  });
});

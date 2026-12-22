import { describe, expect, it } from "vitest";
import { splitPlan } from "./schedule";

describe("splitPlan", () => {
  const day = { id: "a", period: "day" as const };
  const am = { id: "b", period: "am" as const };
  const pm = { id: "c", period: "pm" as const };

  it("keeps the morning when only the afternoon changes", () => {
    expect(splitPlan([day], "pm")).toEqual({ moved: [], shrunk: [{ id: "a", period: "am" }] });
    expect(splitPlan([am, pm], "pm")).toEqual({ moved: ["c"], shrunk: [] });
  });
  it("replaces everything when the whole day changes", () => {
    expect(splitPlan([day, am, pm], "day")).toEqual({ moved: ["a", "b", "c"], shrunk: [] });
  });
});

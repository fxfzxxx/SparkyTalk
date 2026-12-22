import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { BlueprintExtraction, CommandInterpretation } from "@sparkytalk/shared";
import { describe, expect, it } from "vitest";
import { buildCommandRefs } from "./command-refs";
import { renderCommandContext } from "./interpret-command";

describe("structured output schemas", () => {
  it("convert to JSON schema for the API", () => {
    for (const schema of [CommandInterpretation, BlueprintExtraction]) {
      const format = betaZodOutputFormat(schema);
      expect(format.type).toBe("json_schema");
      expect(JSON.stringify(format.schema)).toContain('"additionalProperties":false');
    }
  });

  it("parses a representative model output", () => {
    const parsed = CommandInterpretation.parse({
      summary: "明天安排张伟去 151 Coast Rd 拉线",
      actions: [
        {
          type: "create_job",
          site: { id: "site-1", spoken: "151 coast rd" },
          title: "拉线",
          stage: "rough_in",
          assignees: [{ id: "emp-1", spoken: "小张" }],
          date: "2026-09-30",
          period: "day",
          notes: null,
        },
      ],
    });
    expect(parsed.actions[0]?.type).toBe("create_job");
  });
});

describe("renderCommandContext", () => {
  it("includes NZ today/tomorrow and entity ids", () => {
    const text = renderCommandContext({
      today: "2026-09-29",
      speaker: { id: "boss", name: "Aaron", role: "owner" },
      speakerSitesToday: ["site-1"],
      employees: [{ id: "emp-1", name: "张伟", aliases: ["小张"], role: "worker" }],
      sites: [
        {
          id: "site-1",
          displayName: "151 Coast Rd",
          officialAddress: null,
          aliases: [],
          levels: [],
          items: [{ id: "item-1", name: "主线缆", aliases: ["mains"], status: "not_started", remainingDays: null }],
        },
      ],
    });
    expect(text).toContain("2026-09-29 (Tuesday)");
    expect(text).toContain("Tomorrow: 2026-09-30");
    expect(text).toContain('"ref":"E1"');
    expect(text).not.toContain("emp-1");
    expect(text).toContain(`Speaker's sites today: ["S1"]`);
    expect(text).toContain('"items":[{"ref":"I1","name":"主线缆","aliases":["mains"]}]');
  });
});

describe("effortFromEnv", () => {
  it("reads a valid effort and falls back otherwise", async () => {
    const { effortFromEnv } = await import("./client");
    process.env.TEST_EFFORT = " LOW ";
    expect(effortFromEnv("TEST_EFFORT", "medium")).toBe("low");
    process.env.TEST_EFFORT = "fastest";
    expect(effortFromEnv("TEST_EFFORT", "medium")).toBe("medium");
    delete process.env.TEST_EFFORT;
    expect(effortFromEnv("TEST_EFFORT", "high")).toBe("high");
  });
});

describe("buildCommandRefs", () => {
  const refs = buildCommandRefs({
    today: "2026-09-29",
    speaker: { id: "emp-1", name: "张伟", role: "worker" },
    speakerSitesToday: ["site-1"],
    employees: [{ id: "emp-1", name: "张伟", aliases: ["小张"], role: "worker" }],
    sites: [
      {
        id: "site-1",
        displayName: "151 Coast Rd",
        officialAddress: null,
        aliases: [],
        levels: [
          { id: "lv-g", name: "Ground", rooms: [{ id: "room-a", name: "Kitchen" }, { id: "room-b", name: "Lounge" }] },
          { id: "lv-1", name: "First", rooms: [{ id: "room-c", name: "Master" }] },
        ],
        items: [{ id: "item-1", name: "主线缆", aliases: [], status: "not_started", remainingDays: null }],
      },
    ],
  } as unknown as Parameters<typeof buildCommandRefs>[0]);

  it("maps refs back to ids, expands levels, and drops made-up refs", () => {
    const out = refs.resolve({
      summary: "s",
      actions: [
        {
          type: "report_progress",
          site: { id: "S1", spoken: "151" },
          updates: [
            { roomId: "R2", roomSpoken: "客厅", stage: "rough_in", status: "in_progress", remainingDays: 0.5 },
            { roomId: "L1", roomSpoken: "一楼", stage: "rough_in", status: "done", remainingDays: null },
            { roomId: "r3", roomSpoken: "主卧", stage: "prewire", status: "done", remainingDays: null },
            { roomId: "R99", roomSpoken: "车库", stage: "prewire", status: "done", remainingDays: null },
          ],
          items: [
            { itemId: "I1", name: "主线缆", status: "not_started", remainingDays: null },
            { itemId: null, name: "EV 充电桩", status: "done", remainingDays: null },
          ],
          note: null,
        },
        {
          type: "create_job",
          site: { id: "S7", spoken: "somewhere" },
          title: "t",
          stage: null,
          assignees: [{ id: "E1", spoken: "小张" }],
          date: null,
          period: "day",
          notes: null,
        },
      ],
    });
    const progress = out.actions[0];
    if (progress?.type !== "report_progress") throw new Error("wrong type");
    expect(progress.site.id).toBe("site-1");
    const byRoom = Object.fromEntries(progress.updates.map((u) => [`${u.roomId}|${u.stage}`, u.status]));
    expect(byRoom).toEqual({
      "room-a|rough_in": "done",
      "room-b|rough_in": "in_progress", // named room beats its level
      "room-c|prewire": "done",
      "null|prewire": "done",
    });
    expect(progress.items.map((i) => i.itemId)).toEqual(["item-1", null]);
    const job = out.actions[1];
    if (job?.type !== "create_job") throw new Error("wrong type");
    expect(job.site.id).toBeNull();
    expect(job.assignees[0]?.id).toBe("emp-1");
  });

  it("turns stored ids back into refs for replaying a conversation", () => {
    const back = refs.toRefs({
      summary: "s",
      actions: [
        {
          type: "report_progress",
          site: { id: "site-1", spoken: "151" },
          updates: [{ roomId: "room-c", roomSpoken: "主卧", stage: "rough_in", status: "done", remainingDays: null }],
          items: [{ itemId: "item-1", name: "主线缆", status: "done", remainingDays: null }],
          note: null,
        },
        { type: "clarify", question: "哪个小张？", options: ["张伟", "张强"] },
      ],
    });
    const p = back.actions[0];
    if (p?.type !== "report_progress") throw new Error("wrong type");
    expect([p.site.id, p.updates[0]?.roomId, p.items[0]?.itemId]).toEqual(["S1", "R3", "I1"]);
  });

  it("reads references out of a partial answer for the live console", () => {
    const partial =
      '{"actions":[{"type":"report_progress","site":{"id":"S1","spoken":"151 coast rd"},"updates":[{"roomId":"L1","roomSpoken":"一楼","stage":"rough_in"},{"roomId":null,"roomSpoken":"车库"';
    expect(refs.traces(partial)).toEqual([
      { kind: "site", spoken: "151 coast rd", matched: "151 Coast Rd" },
      { kind: "level", spoken: "一楼", matched: "151 Coast Rd Ground（2 间）" },
      { kind: "room", spoken: "车库", matched: null },
    ]);
    expect(refs.traces('{"actions":[{"type":"create_job","site":{"id":null,"spoken":"老王家"},"title":"t","stage":null,"assignees":[{"id":"E1","spoken":"小张"}')).toEqual([
      { kind: "site", spoken: "老王家", matched: null },
      { kind: "person", spoken: "小张", matched: "张伟" },
    ]);
  });
});

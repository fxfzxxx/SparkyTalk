import { describe, expect, it } from "vitest";
import { createApiClient } from "./api-client";
import { describeProgress, progressFromPartial, progressStep, type CommandProgress } from "./progress";

describe("progressFromPartial", () => {
  it("counts what the model has written so far", () => {
    const partial =
      '{"actions":[{"type":"report_progress","site":{"id":"S1","spoken":"151"},"updates":[{"roomId":"L1","roomSpoken":"一楼","stage":"rough_in"},{"roomId":"R4","roomSpoken":"主卧"';
    const p = progressFromPartial(partial);
    expect(p).toEqual({ stage: "writing", kind: "report_progress", actions: 1, updates: 2, items: 0 });
    expect(describeProgress(p)).toBe("正在生成：进度汇报（已写 2 条房间进度）");
    expect(progressStep(p)).toBe(2);
  });

  it("names a schedule action before it is finished", () => {
    const p = progressFromPartial('{"actions":[{"type":"create_job","site":{"id":"S1"');
    expect(describeProgress(p)).toBe("正在生成：安排工作");
    expect(describeProgress(progressFromPartial('{"actions":['))).toBe("AI 正在写结果…");
  });
});

describe("commandWithProgress", () => {
  it("reads progress lines split across chunks, then the result", async () => {
    const lines = [
      { type: "progress", stage: "reading" },
      { type: "progress", stage: "thinking" },
      { type: "progress", stage: "writing", kind: "create_job", actions: 1, updates: 0, items: 0 },
      { type: "result", proposal: { proposalId: "p1", summary: "ok", actions: [], issues: [] } },
    ]
      .map((l) => JSON.stringify(l) + "\n")
      .join("");
    const bytes = new TextEncoder().encode(lines);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        // Odd-sized chunks so lines (and multi-byte characters) are cut in the middle.
        for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7));
        controller.close();
      },
    });
    const fakeFetch = (async () => new Response(body, { status: 200 })) as typeof fetch;
    const api = createApiClient({ baseUrl: "http://x", getToken: () => "t", streamingFetch: fakeFetch });
    const seen: CommandProgress["stage"][] = [];
    const proposal = await api.commandWithProgress("hi", (p) => seen.push(p.stage));
    expect(seen).toEqual(["reading", "thinking", "writing"]);
    expect(proposal.proposalId).toBe("p1");
  });

  it("turns an error line into ApiError", async () => {
    const fakeFetch = (async () =>
      new Response(JSON.stringify({ type: "error", status: 422, body: { error: "ai_refused" } }) + "\n")) as typeof fetch;
    const api = createApiClient({ baseUrl: "http://x", getToken: () => "t", streamingFetch: fakeFetch });
    await expect(api.commandWithProgress("hi", () => {})).rejects.toMatchObject({ status: 422 });
  });
});

/**
 * Live progress of an AI command while the user waits (streamed by POST /v1/ai/command/stream).
 * Stages are real events from the server, not a timer: the step only advances when it happens.
 */
import type { ProposedAction } from "./schemas/ai";

export type CommandProgress =
  /** Server is loading staff and sites for the AI. */
  | { stage: "reading" }
  /** Request sent; the model is thinking. */
  | { stage: "thinking" }
  /** The model is writing its answer; counts grow as it goes. */
  | {
      stage: "writing";
      /** Kind of the action being written, once the model has named it. */
      kind: ProposedAction["type"] | null;
      actions: number;
      updates: number;
      items: number;
    };

/**
 * Everything the AI console shows, streamed by POST /v1/ai/command/stream (one JSON object per line).
 * `stage` lines move the step list; the rest is raw material for the live view.
 */
export type CommandStreamEvent =
  | ({ type: "progress" } & CommandProgress)
  /** A piece of the model's reasoning summary (English or Chinese, as the model writes it). */
  | { type: "thinking"; text: string }
  /** A piece of the raw structured answer as it is generated. */
  | { type: "output"; text: string }
  /** One resolved reference, e.g. 人员 "小张" → 张伟. */
  | { type: "trace"; kind: "person" | "site" | "room" | "level" | "item"; spoken: string; matched: string | null }
  /** Request facts known before the answer: which model, how much context. */
  | { type: "meta"; model: string; effort: string; employees: number; sites: number; rooms: number; turns: number };

/** Real numbers from the API's usage report, shown under the answer. */
export interface CommandStats {
  model: string;
  ms: number;
  effort: string;
  inputTokens: number;
  cacheReadTokens: number;
  outputTokens: number;
}

export const COMMAND_STEPS = [
  { stage: "reading", label: "读取员工和工地" },
  { stage: "thinking", label: "AI 理解你的话" },
  { stage: "writing", label: "生成结果" },
] as const;

const KIND_LABEL: Record<ProposedAction["type"], string> = {
  create_job: "安排工作",
  change_schedule: "改计划",
  report_progress: "进度汇报",
  clarify: "有问题要问你",
};

/** One line describing the current step, e.g. "正在生成：进度汇报（已写 3 条房间进度）". */
export function describeProgress(p: CommandProgress): string {
  switch (p.stage) {
    case "reading":
      return "正在读取员工和工地…";
    case "thinking":
      return "AI 正在理解你的话…";
    case "writing": {
      if (!p.kind) return "AI 正在写结果…";
      if (p.kind !== "report_progress") {
        return p.actions > 1 ? `正在生成：${KIND_LABEL[p.kind]}（第 ${p.actions} 条）` : `正在生成：${KIND_LABEL[p.kind]}`;
      }
      const parts = [p.updates ? `${p.updates} 条房间进度` : "", p.items ? `${p.items} 个工作项` : ""].filter(Boolean);
      return parts.length ? `正在生成：进度汇报（已写 ${parts.join("、")}）` : "正在生成：进度汇报…";
    }
  }
}

/** Index into COMMAND_STEPS of the current stage. */
export function progressStep(p: CommandProgress | null): number {
  if (!p) return 0;
  return COMMAND_STEPS.findIndex((s) => s.stage === p.stage);
}

/**
 * Progress from the model's partial JSON text. Plain counting, no parsing:
 * the text is incomplete until the end, so this only needs to be roughly right.
 */
export function progressFromPartial(text: string): CommandProgress {
  const kinds = [...text.matchAll(/"type"\s*:\s*"(create_job|change_schedule|report_progress|clarify)"/g)];
  const count = (key: string) => text.split(`"${key}"`).length - 1;
  return {
    stage: "writing",
    kind: (kinds[kinds.length - 1]?.[1] as ProposedAction["type"] | undefined) ?? null,
    actions: kinds.length,
    updates: count("roomSpoken"),
    items: count("itemId"),
  };
}

export type CommandTrace = Omit<Extract<CommandStreamEvent, { type: "trace" }>, "type">;
export type CommandMeta = Omit<Extract<CommandStreamEvent, { type: "meta" }>, "type">;

/** What the AI console shows while a command runs, built up from stream events. */
export interface CommandLive {
  progress: CommandProgress | null;
  meta: CommandMeta | null;
  /** Reasoning summary so far. */
  thinking: string;
  /** Raw answer so far. */
  output: string;
  /** Distinct references resolved so far, in order. */
  traces: CommandTrace[];
}

export const EMPTY_LIVE: CommandLive = { progress: null, meta: null, thinking: "", output: "", traces: [] };

export function reduceLive(s: CommandLive, e: CommandStreamEvent): CommandLive {
  switch (e.type) {
    case "progress": {
      const { type: _t, ...progress } = e;
      // Back to thinking mid-answer means the answer restarted (refusal fallback).
      return progress.stage === "thinking" && s.output ? { ...s, progress, output: "", traces: [] } : { ...s, progress };
    }
    case "meta": {
      const { type: _t, ...meta } = e;
      return { ...s, meta };
    }
    case "thinking":
      return { ...s, thinking: s.thinking + e.text };
    case "output":
      return { ...s, output: s.output + e.text };
    case "trace": {
      const { type: _t, ...trace } = e;
      const same = (t: CommandTrace) => t.kind === trace.kind && t.spoken === trace.spoken && t.matched === trace.matched;
      return s.traces.some(same) ? s : { ...s, traces: [...s.traces, trace] };
    }
  }
}

export const TRACE_LABEL: Record<CommandTrace["kind"], string> = {
  person: "人员",
  site: "工地",
  level: "楼层",
  room: "房间",
  item: "工作项",
};

/** "claude-opus-5-5 · 6.6 秒 · 输入 924 + 缓存 3,461 · 输出 644 tokens（含推理）" */
export function describeStats(s: CommandStats): string {
  const n = (x: number) => x.toLocaleString("en-NZ");
  const cache = s.cacheReadTokens ? ` + 缓存 ${n(s.cacheReadTokens)}` : "";
  return `${s.model} · ${(s.ms / 1000).toFixed(1)} 秒 · 输入 ${n(s.inputTokens)}${cache} · 输出 ${n(s.outputTokens)} tokens（含推理）`;
}

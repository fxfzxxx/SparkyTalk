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

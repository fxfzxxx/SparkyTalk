import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import {
  CommandInterpretation,
  progressFromPartial,
  type CommandProgress,
  type CommandStreamEvent,
  type Employee,
  type LocalDate,
  type Site,
} from "@sparkytalk/shared";
import {
  AiParseError,
  AiRefusalError,
  FALLBACK_BETA,
  MODEL,
  callStats,
  effortFromEnv,
  getClient,
  type CallStats,
} from "./client";
import { buildCommandRefs } from "./command-refs";
import { COMMAND_PROMPT_VERSION, COMMAND_SYSTEM_PROMPT } from "./prompts/command";

export interface CommandContext {
  today: LocalDate;
  speaker: Pick<Employee, "id" | "name" | "role">;
  /** Site ids the speaker is scheduled at today; the default site for progress reports. */
  speakerSitesToday: string[];
  employees: Pick<Employee, "id" | "name" | "aliases" | "role">[];
  sites: Pick<Site, "id" | "displayName" | "officialAddress" | "aliases" | "levels" | "items">[];
}

/** The context block the model sees (short refs instead of UUIDs; see command-refs.ts). */
export function renderCommandContext(ctx: CommandContext): string {
  return buildCommandRefs(ctx).text;
}

export interface InterpretResult {
  interpretation: CommandInterpretation;
  promptVersion: string;
  model: string;
  stats: CallStats;
}

/** One turn of a command conversation; every turn but the last has the answer the AI gave. */
export interface ConversationTurn {
  transcript: string;
  answer?: CommandInterpretation;
}

const FOLLOW_UP = `Follow-up from the speaker, replying to your last answer (a correction, an answer to your question, or a chosen option). Return the complete, updated set of actions for the whole conversation, not only the change.`;

export async function interpretCommand(
  conversation: ConversationTurn[],
  ctx: CommandContext,
  /** Live view of the call: stages, reasoning summary, raw output and resolved references. */
  onEvent?: (event: CommandStreamEvent) => void,
): Promise<InterpretResult> {
  // Tunable without a code change: set AI_COMMAND_EFFORT (low/medium/high) on the API service.
  const effort = effortFromEnv("AI_COMMAND_EFFORT", "medium");
  const refs = buildCommandRefs(ctx);

  const messages: { role: "user" | "assistant"; content: string }[] = [];
  conversation.forEach((turn, i) => {
    messages.push({
      role: "user",
      content: i === 0 ? `${refs.text}\n\nTranscript:\n${turn.transcript}` : `${FOLLOW_UP}\n\n${turn.transcript}`,
    });
    if (turn.answer && i < conversation.length - 1) {
      messages.push({ role: "assistant", content: JSON.stringify(refs.toRefs(turn.answer)) });
    }
  });

  const started = performance.now();
  // Streamed so the user sees the work; the result is the same as a plain call.
  const stream = getClient().beta.messages.stream({
    model: MODEL,
    max_tokens: 16000,
    betas: [FALLBACK_BETA],
    fallbacks: "default",
    // Summaries only change what is shown; thinking itself (and its cost) is the same.
    thinking: { type: "adaptive", display: onEvent ? "summarized" : "omitted" },
    output_config: { effort, format: betaZodOutputFormat(CommandInterpretation) },
    system: [{ type: "text", text: COMMAND_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
    messages,
  });

  if (onEvent) {
    onEvent({ type: "meta", model: MODEL, effort, ...refs.counts, turns: conversation.length });
    onEvent({ type: "progress", stage: "thinking" });
    let text = "";
    let lastProgress = JSON.stringify({ stage: "thinking" });
    let traced = 0;
    stream.on("streamEvent", (event) => {
      if (event.type === "content_block_start" && event.content_block.type === "thinking") {
        // A refusal fallback restarts the answer on another model.
        if (text) {
          text = "";
          traced = 0;
          lastProgress = JSON.stringify({ stage: "thinking" });
          onEvent({ type: "progress", stage: "thinking" });
        }
        return;
      }
      if (event.type !== "content_block_delta") return;
      if (event.delta.type === "thinking_delta") {
        if (event.delta.thinking) onEvent({ type: "thinking", text: event.delta.thinking });
        return;
      }
      if (event.delta.type !== "text_delta") return;
      text += event.delta.text;
      onEvent({ type: "output", text: event.delta.text });
      const progress: CommandProgress = progressFromPartial(text);
      const key = JSON.stringify(progress);
      if (key !== lastProgress) {
        lastProgress = key;
        onEvent({ type: "progress", ...progress });
      }
      const traces = refs.traces(text);
      for (; traced < traces.length; traced++) onEvent({ type: "trace", ...traces[traced]! });
    });
  }

  const response = await stream.finalMessage();
  if (response.stop_reason === "refusal") {
    throw new AiRefusalError(response.stop_details?.category ?? null);
  }
  if (!response.parsed_output) {
    throw new AiParseError(response.stop_reason);
  }
  return {
    interpretation: refs.resolve(response.parsed_output),
    promptVersion: COMMAND_PROMPT_VERSION,
    model: response.model,
    stats: callStats(started, effort, response.usage),
  };
}

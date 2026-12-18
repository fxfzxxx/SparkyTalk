import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import {
  CommandInterpretation,
  progressFromPartial,
  type CommandProgress,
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

export async function interpretCommand(
  transcript: string,
  ctx: CommandContext,
  /** Called as the model moves from thinking to writing, and as the answer grows. */
  onProgress?: (progress: CommandProgress) => void,
): Promise<InterpretResult> {
  // Tunable without a code change: set AI_COMMAND_EFFORT (low/medium/high) on the API service.
  const effort = effortFromEnv("AI_COMMAND_EFFORT", "medium");
  const refs = buildCommandRefs(ctx);
  const started = performance.now();
  // Streamed so the user sees progress; the result is the same as a plain call.
  const stream = getClient().beta.messages.stream({
    model: MODEL,
    max_tokens: 16000,
    betas: [FALLBACK_BETA],
    fallbacks: "default",
    output_config: { effort, format: betaZodOutputFormat(CommandInterpretation) },
    system: [{ type: "text", text: COMMAND_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
    messages: [
      {
        role: "user",
        content: `${refs.text}\n\nTranscript:\n${transcript}`,
      },
    ],
  });

  if (onProgress) {
    onProgress({ stage: "thinking" });
    let text = "";
    let last = "";
    stream.on("streamEvent", (event) => {
      if (event.type === "content_block_start" && event.content_block.type === "thinking") {
        // A refusal fallback restarts the answer on another model: go back to "thinking".
        text = "";
      } else if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        text += event.delta.text;
      } else {
        return;
      }
      const progress: CommandProgress = text ? progressFromPartial(text) : { stage: "thinking" };
      const key = JSON.stringify(progress);
      if (key !== last) {
        last = key;
        onProgress(progress);
      }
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

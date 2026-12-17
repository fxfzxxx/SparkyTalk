import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import {
  CommandInterpretation,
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
): Promise<InterpretResult> {
  // Tunable without a code change: set AI_COMMAND_EFFORT (low/medium/high) on the API service.
  const effort = effortFromEnv("AI_COMMAND_EFFORT", "medium");
  const refs = buildCommandRefs(ctx);
  const started = performance.now();
  const response = await getClient().beta.messages.parse({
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

import Anthropic from "@anthropic-ai/sdk";

export const MODEL = "claude-opus-5-5";

/**
 * Server-side refusal fallback: if the primary model declines, the API re-runs
 * the request on Anthropic's recommended fallback model within the same call.
 */
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";
const EFFORTS: readonly Effort[] = ["low", "medium", "high", "xhigh", "max"];

/** Effort from an environment variable (e.g. AI_COMMAND_EFFORT), falling back to `fallback`. */
export function effortFromEnv(name: string, fallback: Effort): Effort {
  const value = process.env[name]?.trim().toLowerCase();
  return EFFORTS.includes(value as Effort) ? (value as Effort) : fallback;
}

/** Timing and token usage of one model call, for finding where the wait goes. */
export interface CallStats {
  ms: number;
  effort: Effort;
  inputTokens: number;
  cacheReadTokens: number;
  /** Includes thinking tokens. */
  outputTokens: number;
}

export function callStats(
  started: number,
  effort: Effort,
  usage: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null },
): CallStats {
  return {
    ms: Math.round(performance.now() - started),
    effort,
    inputTokens: usage.input_tokens,
    cacheReadTokens: usage.cache_read_input_tokens ?? 0,
    outputTokens: usage.output_tokens,
  };
}

let shared: Anthropic | undefined;

/** Lazily constructed so importing this package never requires an API key. */
export function getClient(): Anthropic {
  shared ??= new Anthropic();
  return shared;
}

export class AiRefusalError extends Error {
  constructor(readonly category: string | null) {
    super(`Model declined the request${category ? ` (${category})` : ""}`);
    this.name = "AiRefusalError";
  }
}

export class AiParseError extends Error {
  constructor(readonly stopReason: string | null) {
    super(`Model output could not be parsed (stop_reason: ${stopReason})`);
    this.name = "AiParseError";
  }
}

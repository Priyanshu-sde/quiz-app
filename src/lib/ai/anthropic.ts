import Anthropic from "@anthropic-ai/sdk";
import { env } from "@/lib/env";
import { withRetry } from "./concurrency";

export const anthropic = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });

export const AI_MODEL = env.ANTHROPIC_MODEL;
export const REVIEW_MODEL = env.ANTHROPIC_REVIEW_MODEL;

type JsonSchema = Record<string, unknown>;

/**
 * Call Claude with a JSON Schema and return the parsed, validated object.
 *
 * Uses adaptive thinking + structured outputs (output_config.format). No
 * sampling params (temperature/top_p) — those 400 on Opus 4.8. Streaming is
 * used so large generations don't hit SDK HTTP timeouts.
 */
export async function generateStructured<T>(args: {
  system: string;
  prompt: string;
  schema: JsonSchema;
  schemaName: string;
  maxTokens?: number;
  effort?: "low" | "medium" | "high";
  // Override the model (e.g. a small reviewer model). Defaults to AI_MODEL.
  model?: string;
  // Adaptive thinking + `effort` are Opus-only. Set "off" for models like
  // Haiku 4.5 that reject both but still support structured outputs.
  thinking?: "adaptive" | "off";
}): Promise<T> {
  const thinkingMode = args.thinking ?? "adaptive";
  // Cast through unknown: adaptive thinking + output_config.format may not be
  // present in older SDK type defs, but the API accepts them.
  const outputConfig: Record<string, unknown> = {
    format: { type: "json_schema", schema: args.schema },
  };
  // `effort` errors on Haiku/older models — only send it with adaptive thinking.
  if (thinkingMode === "adaptive") outputConfig.effort = args.effort ?? "medium";

  const params = {
    model: args.model ?? AI_MODEL,
    max_tokens: args.maxTokens ?? 8000,
    ...(thinkingMode === "adaptive" ? { thinking: { type: "adaptive" } } : {}),
    output_config: outputConfig,
    system: args.system,
    messages: [{ role: "user", content: args.prompt }],
  } as unknown as Anthropic.MessageStreamParams;

  // Retry transient failures (429 rate limits, 529 overloaded, 5xx, network).
  // Auth/client errors (401/403/400) and refusals are not retried.
  return withRetry(
    async () => {
      const stream = anthropic.messages.stream(params);
      const message = await stream.finalMessage();

      if (message.stop_reason === "refusal") {
        const e = new Error("Claude refused to generate the requested content");
        (e as { noRetry?: boolean }).noRetry = true;
        throw e;
      }

      const text = message.content
        .filter((b): b is Anthropic.TextBlock => b.type === "text")
        .map((b) => b.text)
        .join("");

      if (!text) throw new Error("Empty response from Claude");

      try {
        return JSON.parse(text) as T;
      } catch {
        // Defensive: strip markdown fences if the model wrapped output.
        const cleaned = text.replace(/^```(?:json)?\s*|\s*```$/g, "").trim();
        return JSON.parse(cleaned) as T;
      }
    },
    {
      retries: 3,
      onRetry: (err, attempt, delay) =>
        console.warn(
          `[anthropic] transient error, retry ${attempt} in ${delay}ms:`,
          (err as Error)?.message ?? err,
        ),
    },
  );
}

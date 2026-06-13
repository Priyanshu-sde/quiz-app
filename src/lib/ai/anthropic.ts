import Anthropic from "@anthropic-ai/sdk";
import { env } from "@/lib/env";

export const anthropic = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY });

export const AI_MODEL = env.ANTHROPIC_MODEL;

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
}): Promise<T> {
  // Cast through unknown: adaptive thinking + output_config.format may not be
  // present in older SDK type defs, but the API accepts them.
  const params = {
    model: AI_MODEL,
    max_tokens: args.maxTokens ?? 8000,
    thinking: { type: "adaptive" },
    output_config: {
      effort: args.effort ?? "medium",
      format: {
        type: "json_schema",
        schema: args.schema,
      },
    },
    system: args.system,
    messages: [{ role: "user", content: args.prompt }],
  } as unknown as Anthropic.MessageStreamParams;

  const stream = anthropic.messages.stream(params);

  const message = await stream.finalMessage();

  if (message.stop_reason === "refusal") {
    throw new Error("Claude refused to generate the requested content");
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
}

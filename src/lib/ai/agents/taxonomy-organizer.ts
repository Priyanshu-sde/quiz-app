import { z } from "zod";
import { generateStructured } from "@/lib/ai/anthropic";

export const organizeSchema = z.object({
  moves: z
    .array(
      z.object({
        topic: z.string(),
        fromSubject: z.string(),
        toSubject: z.string(),
        reason: z.string().max(300),
      }),
    )
    .max(200),
  merges: z
    .array(
      z.object({
        topic: z.string(),
        fromSubject: z.string(),
        intoTopic: z.string(),
        intoSubject: z.string(),
        reason: z.string().max(300),
      }),
    )
    .max(200),
});
export type OrganizeResult = z.infer<typeof organizeSchema>;

const JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    moves: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          topic: { type: "string" },
          fromSubject: { type: "string" },
          toSubject: { type: "string" },
          reason: { type: "string" },
        },
        required: ["topic", "fromSubject", "toSubject", "reason"],
      },
    },
    merges: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          topic: { type: "string" },
          fromSubject: { type: "string" },
          intoTopic: { type: "string" },
          intoSubject: { type: "string" },
          reason: { type: "string" },
        },
        required: ["topic", "fromSubject", "intoTopic", "intoSubject", "reason"],
      },
    },
  },
  required: ["moves", "merges"],
};

const SYSTEM = `You are a senior technical-interview curriculum architect reviewing a topic taxonomy.
You are given every SUBJECT and its current TOPICS. Propose corrective operations:

- MOVES: a topic that clearly belongs under a DIFFERENT existing subject. Only move when the
  fit is obviously wrong (e.g. a database topic filed under Operating Systems). The toSubject
  MUST be one of the existing subjects listed.
- MERGES: a topic that is a duplicate or near-synonym of ANOTHER existing topic (same subject or
  different). Merge the redundant one (topic/fromSubject) INTO the canonical survivor
  (intoTopic/intoSubject). Both must be existing topics. Pick the clearer/more canonical name as
  the survivor.

Rules:
- Only reference subjects and topics that actually exist in the input — never invent names.
- Be conservative: propose an operation only when you are confident. No speculative reshuffling.
- Do NOT propose adding new topics here (that is handled separately).
- Each operation needs a short, concrete reason.
- If nothing needs changing, return empty arrays.`;

export interface OrganizeInput {
  subjects: { name: string; topics: { name: string; questionCount: number }[] }[];
}

export async function organizeTaxonomy(input: OrganizeInput): Promise<OrganizeResult> {
  const catalog = input.subjects
    .map(
      (s) =>
        `## ${s.name}\n${
          s.topics.length
            ? s.topics.map((t) => `- ${t.name} (${t.questionCount} questions)`).join("\n")
            : "(no topics)"
        }`,
    )
    .join("\n\n");

  const result = await generateStructured<OrganizeResult>({
    system: SYSTEM,
    prompt: `Current taxonomy:\n\n${catalog}\n\nPropose moves and merges.`,
    schema: JSON_SCHEMA,
    schemaName: "taxonomy_organize",
    maxTokens: 6000,
    effort: "high",
  });

  return organizeSchema.parse(result);
}

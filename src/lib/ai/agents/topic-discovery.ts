import { z } from "zod";
import { generateStructured, AI_MODEL } from "@/lib/ai/anthropic";

export const topicSchema = z.object({
  topics: z
    .array(
      z.object({
        name: z.string(),
        importanceScore: z.number().int().min(0).max(100),
        frequencyScore: z.number().int().min(0).max(100),
      }),
    )
    .min(1)
    .max(200),
});
export type TopicDiscoveryResult = z.infer<typeof topicSchema>;

const JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    topics: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          name: { type: "string" },
          importanceScore: { type: "integer" },
          frequencyScore: { type: "integer" },
        },
        required: ["name", "importanceScore", "frequencyScore"],
      },
    },
  },
  required: ["topics"],
};

const SYSTEM = `You are a senior technical interviewer who has conducted thousands of software engineering interviews.
Given a subject, enumerate the EXHAUSTIVE list of interview topics candidates are tested on.
For each topic provide:
- importanceScore (0-100): how foundational/important the topic is to mastering the subject.
- frequencyScore (0-100): how often it is actually asked in real interviews (100 = asked extremely often, 20 = rarely).
Cover breadth: include both fundamentals and advanced/edge topics. Use concise canonical topic names (e.g. "ACID", "Isolation Levels", "Query Optimization"). Do not include duplicates.`;

export async function discoverTopics(subjectName: string): Promise<TopicDiscoveryResult> {
  const result = await generateStructured<TopicDiscoveryResult>({
    system: SYSTEM,
    prompt: `Subject: ${subjectName}\n\nList all interview topics for this subject with importance and frequency scores.`,
    schema: JSON_SCHEMA,
    schemaName: "topic_discovery",
    maxTokens: 6000,
    effort: "high",
  });
  // Defensively cap before validation — the API doesn't enforce array length.
  if (Array.isArray(result?.topics) && result.topics.length > 200) {
    result.topics = result.topics.slice(0, 200);
  }
  const parsed = topicSchema.parse(result);
  void AI_MODEL;
  return parsed;
}

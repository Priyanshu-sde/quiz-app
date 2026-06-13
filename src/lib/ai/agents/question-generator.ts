import { z } from "zod";
import { generateStructured } from "@/lib/ai/anthropic";

export const mcqSchema = z.object({
  question: z.string().min(10),
  optionA: z.string().min(1),
  optionB: z.string().min(1),
  optionC: z.string().min(1),
  optionD: z.string().min(1),
  correctAnswer: z.enum(["A", "B", "C", "D"]),
  explanation: z.string().min(10),
  difficulty: z.number().int().min(600).max(3200),
  tags: z.array(z.string()).max(8),
});
export type GeneratedMCQ = z.infer<typeof mcqSchema>;

const JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    question: { type: "string" },
    optionA: { type: "string" },
    optionB: { type: "string" },
    optionC: { type: "string" },
    optionD: { type: "string" },
    correctAnswer: { type: "string", enum: ["A", "B", "C", "D"] },
    explanation: { type: "string" },
    difficulty: { type: "integer" },
    tags: { type: "array", items: { type: "string" } },
  },
  required: [
    "question",
    "optionA",
    "optionB",
    "optionC",
    "optionD",
    "correctAnswer",
    "explanation",
    "difficulty",
    "tags",
  ],
};

// Shared difficulty calibration — used both when authoring new questions and when
// re-grading existing ones, so both stay on the same scale.
export const DIFFICULTY_RUBRIC = `DIFFICULTY CALIBRATION — this is the most important rule.
The difficulty describes the EXPERIENCE LEVEL of the person who should be able to answer
the question. Judge a question's ACTUAL difficulty — the depth of concept, the amount of
reasoning, how niche the knowledge is — against that persona. A hard question must NOT be
labelled with a low difficulty; the number MUST match the band:
- below 1000: a complete beginner who hasn't started the topic or is barely familiar.
  Only basic terminology, definitions, and recognition. No code tracing, no multi-step reasoning.
- 1000–1199: someone currently learning the topic who hasn't practiced it yet.
  Understanding of core concepts and simple definitions; single-step reasoning at most.
- 1200–1599: someone just starting out who builds small trial projects.
  Straightforward application of basic concepts in simple, common scenarios.
- 1600–1999: someone who has learned the topic and used it across many projects.
  Solid practical application, common patterns, and typical trade-offs.
- 2000–2399: someone who has applied the concept in real-world, industry-grade software.
  Deeper understanding: edge cases, performance, design trade-offs, non-obvious behavior.
- 2400 and above: rare expert / architect-level depth — subtle internals, complex
  multi-factor reasoning. Use sparingly.
When unsure, err on the SIMPLER (lower) side.`;

const SYSTEM = `You are an expert author of technical-interview multiple-choice questions.
Write ONE high-quality MCQ for the requested subject/topic with these rules:
- Exactly four options (A-D), exactly one correct.
- Plausible distractors that reflect common misconceptions — not obviously wrong.
- The question must be self-contained and unambiguous.
- explanation: explain why the correct answer is right AND briefly why the others are wrong.
- tags: 2-5 short concept tags.

${DIFFICULTY_RUBRIC}
Set the "difficulty" field to the requested target.

Avoid trivia; test conceptual understanding. Never reference "the above" or images.`;

/** Plain-language persona for a target difficulty, injected into the user prompt. */
export function personaFor(d: number): string {
  if (d < 1000) return "a complete beginner who has barely encountered the topic — basic terminology and recognition only";
  if (d < 1200) return "someone currently learning the topic who hasn't practiced it yet — core concepts and simple definitions";
  if (d < 1600) return "someone just starting out who builds small trial projects — straightforward application in simple scenarios";
  if (d < 2000) return "someone who has learned the topic and used it across many projects — solid practical application and common trade-offs";
  if (d < 2400) return "someone who has applied it in real-world, industry-grade software — edge cases, performance, and design trade-offs";
  return "an expert/architect — subtle internals and complex multi-factor reasoning";
}

export async function generateQuestion(args: {
  subject: string;
  topic: string;
  targetDifficulty: number;
  avoidHints?: string[]; // recent question stems to steer away from
}): Promise<GeneratedMCQ> {
  const avoid =
    args.avoidHints && args.avoidHints.length
      ? `\n\nAvoid producing anything similar to these existing questions:\n${args.avoidHints
          .map((h, i) => `${i + 1}. ${h}`)
          .join("\n")}`
      : "";

  const result = await generateStructured<GeneratedMCQ>({
    system: SYSTEM,
    prompt: `Subject: ${args.subject}\nTopic: ${args.topic}\nTarget difficulty: ~${args.targetDifficulty} — write this so it is answerable by ${personaFor(args.targetDifficulty)}. Set the "difficulty" field to about ${args.targetDifficulty}.\n\nGenerate one MCQ.${avoid}`,
    schema: JSON_SCHEMA,
    schemaName: "mcq",
    maxTokens: 3000,
    effort: "medium",
  });

  return mcqSchema.parse(result);
}

// Text used for the embedding — stem + options capture semantic identity.
export function embeddingText(q: GeneratedMCQ): string {
  return `${q.question}\nA. ${q.optionA}\nB. ${q.optionB}\nC. ${q.optionC}\nD. ${q.optionD}`;
}

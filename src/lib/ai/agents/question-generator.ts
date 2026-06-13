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

const MCQ_ITEM_SCHEMA = {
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

// Batched output — many MCQs per call to amortize the system prompt + thinking.
const BATCH_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    questions: { type: "array", items: MCQ_ITEM_SCHEMA },
  },
  required: ["questions"],
};

// Shared difficulty calibration — used both when authoring new questions and when
// re-grading existing ones, so both stay on the same scale.
export const DIFFICULTY_RUBRIC = `DIFFICULTY CALIBRATION — this is the most important rule.
Difficulty is a SKILL RATING on a 0–5000 scale (Elo-style), NOT a percentage and NOT out of 100.
0 means a total novice who knows nothing about the topic; 5000 means world-class, top-of-field
mastery. For orientation: ~1000 ≈ a beginner, ~1500 ≈ early practitioner, ~2000 ≈ solid working
engineer, ~2500 ≈ strong senior, ~3000+ ≈ expert, and 4000+ is exceptionally rare. So a difficulty
of 1200 out of 5000 is an easy, early-learner question — choose the NUMBER on this 0–5000 scale.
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
Write high-quality MCQs for the requested subject/topic with these rules:
- Exactly four options (A-D), exactly one correct.
- Plausible distractors that reflect common misconceptions — not obviously wrong.
- Each question must be self-contained and unambiguous.
- explanation: explain why the correct answer is right AND briefly why the others are wrong.
- tags: 2-5 short concept tags.
- When asked for several questions, make them DISTINCT — different sub-concepts and angles, no near-duplicates.

${DIFFICULTY_RUBRIC}
Set each question's "difficulty" field to the requested target for that question.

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

/**
 * Generate a BATCH of MCQs in a single Claude call — one per requested target
 * difficulty. Batching amortizes the (large, identical) system prompt and the
 * adaptive-thinking pass across many questions, cutting calls and token cost.
 * Returns up to `targets.length` validated MCQs (the model may occasionally
 * return fewer; extras are clamped).
 */
export async function generateQuestions(args: {
  subject: string;
  topic: string;
  targets: number[]; // one target difficulty per question to produce
  avoidHints?: string[]; // recent question stems to steer away from
}): Promise<GeneratedMCQ[]> {
  const n = args.targets.length;
  if (n === 0) return [];

  const avoid =
    args.avoidHints && args.avoidHints.length
      ? `\n\nAvoid producing anything similar to these existing questions (do not paraphrase them):\n${args.avoidHints
          .map((h, i) => `${i + 1}. ${h}`)
          .join("\n")}`
      : "";

  const targetLines = args.targets
    .map(
      (d, i) =>
        `${i + 1}. difficulty ~${d} (answerable by ${personaFor(d)})`,
    )
    .join("\n");

  const result = await generateStructured<{ questions: unknown[] }>({
    system: SYSTEM,
    prompt: `Subject: ${args.subject}\nTopic: ${args.topic}\n\nGenerate exactly ${n} DISTINCT MCQ${n === 1 ? "" : "s"} for this topic — one for each target below, in order. Set each question's "difficulty" field to about its listed target (remember the 0–5000 scale).\n\nTargets:\n${targetLines}${avoid}`,
    schema: BATCH_SCHEMA,
    schemaName: "mcq_batch",
    // Scale the token budget with batch size (question + 4 options + explanation).
    maxTokens: Math.min(16000, 1500 + 1400 * n),
    effort: "medium",
  });

  const raw = Array.isArray(result?.questions) ? result.questions : [];
  const parsed: GeneratedMCQ[] = [];
  for (const item of raw.slice(0, n)) {
    const ok = mcqSchema.safeParse(item);
    if (ok.success) parsed.push(ok.data); // skip any malformed entry rather than fail the batch
  }
  return parsed;
}

// Text used for the embedding — only the question stem (no options or metadata),
// so dedup keys on the semantic identity of what's being asked.
export function embeddingText(q: Pick<GeneratedMCQ, "question">): string {
  return q.question;
}

import { z } from "zod";
import { generateStructured, REVIEW_MODEL } from "@/lib/ai/anthropic";
import type { GeneratedMCQ } from "./question-generator";

export const reviewSchema = z.object({
  answerCorrect: z.boolean(), // is the marked correctAnswer actually the right one
  singleCorrect: z.boolean(), // is there exactly one defensibly-correct option
  unambiguous: z.boolean(), // self-contained, no ambiguity, no broken references
  explanationAccurate: z.boolean(), // the explanation is factually right
  difficultyReasonable: z.boolean(), // difficulty roughly fits the question (0–5000 scale)
  approved: z.boolean(), // overall: safe to auto-approve and serve to users
  reason: z.string(), // short justification, esp. when not approved
});
export type ReviewVerdict = z.infer<typeof reviewSchema>;

const JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    answerCorrect: { type: "boolean" },
    singleCorrect: { type: "boolean" },
    unambiguous: { type: "boolean" },
    explanationAccurate: { type: "boolean" },
    difficultyReasonable: { type: "boolean" },
    approved: { type: "boolean" },
    reason: { type: "string" },
  },
  required: [
    "answerCorrect",
    "singleCorrect",
    "unambiguous",
    "explanationAccurate",
    "difficultyReasonable",
    "approved",
    "reason",
  ],
};

const SYSTEM = `You are a meticulous reviewer of technical-interview multiple-choice questions.
Independently work out the answer yourself, then check it against the provided answer key.
Approve a question ONLY if ALL of these hold:
- The marked correct answer (correctAnswer) is genuinely correct.
- Exactly ONE option is defensibly correct; the other three are actually wrong.
- The question is self-contained and unambiguous (no "all of the above" traps, no missing context, no references to images or "the above").
- The explanation is factually accurate and actually justifies the correct answer.
- The stated difficulty is roughly reasonable on a 0–5000 skill-rating scale (0 ≈ total novice, ~1000 beginner, ~2500 strong senior, 4000+ expert). Minor mismatches are fine; only flag it if it's wildly off.

Be strict about factual correctness — a wrong answer key or a factually wrong explanation must NOT be approved.
Set "approved" to true only when every check passes. Put the main problem in "reason" when rejecting.`;

/**
 * Auto-review a generated MCQ with a small, fast model (Haiku by default).
 * Haiku 4.5 supports structured outputs but NOT adaptive thinking / effort, so
 * we call with thinking "off". Returns the structured verdict.
 */
export async function reviewQuestion(mcq: GeneratedMCQ): Promise<ReviewVerdict> {
  const prompt = `Subject area question to review.

Question: ${mcq.question}
A. ${mcq.optionA}
B. ${mcq.optionB}
C. ${mcq.optionC}
D. ${mcq.optionD}
Marked correct answer: ${mcq.correctAnswer}
Stated difficulty (0–5000): ${mcq.difficulty}
Explanation: ${mcq.explanation}

Review it against the rules and return the verdict.`;

  const result = await generateStructured<ReviewVerdict>({
    system: SYSTEM,
    prompt,
    schema: JSON_SCHEMA,
    schemaName: "mcq_review",
    model: REVIEW_MODEL,
    thinking: "off",
    maxTokens: 1500,
  });

  return reviewSchema.parse(result);
}

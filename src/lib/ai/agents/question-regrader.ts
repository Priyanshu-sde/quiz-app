import { z } from "zod";
import { generateStructured } from "@/lib/ai/anthropic";
import { DIFFICULTY_RUBRIC } from "./question-generator";

export const regradeSchema = z.object({
  difficulty: z.number().int().min(600).max(3200),
  rationale: z.string().max(300),
});
export type Regrade = z.infer<typeof regradeSchema>;

const JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    difficulty: { type: "integer" },
    rationale: { type: "string" },
  },
  required: ["difficulty", "rationale"],
};

const SYSTEM = `You are calibrating the difficulty of an EXISTING technical-interview MCQ.
You are NOT rewriting the question — only re-assessing how hard it actually is.
Read the question, its options, the correct answer and the explanation, then assign the
difficulty that matches the experience level genuinely required to answer it correctly.

${DIFFICULTY_RUBRIC}

Return the integer difficulty and a one-sentence rationale. Be strict: many questions are
mislabelled as harder than they are. If the question only tests a definition or basic
recognition, it belongs below 1000 regardless of the topic's reputation.`;

export interface RegradeInput {
  subject: string;
  topic: string;
  question: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctAnswer: string;
  explanation: string;
}

export async function regradeQuestion(q: RegradeInput): Promise<Regrade> {
  const prompt = `Subject: ${q.subject}
Topic: ${q.topic}

Question: ${q.question}
A. ${q.optionA}
B. ${q.optionB}
C. ${q.optionC}
D. ${q.optionD}
Correct answer: ${q.correctAnswer}
Explanation: ${q.explanation}

Assess the true difficulty.`;

  const result = await generateStructured<Regrade>({
    system: SYSTEM,
    prompt,
    schema: JSON_SCHEMA,
    schemaName: "regrade",
    maxTokens: 1000,
    effort: "low",
  });

  return regradeSchema.parse(result);
}

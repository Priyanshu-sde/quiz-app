"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { RATING } from "@/lib/rating/config";
import { auth } from "@/lib/auth";
import {
  startIntroQuiz,
  startQuiz,
  submitQuiz,
  type SubmittedAnswer,
} from "@/server/services/quiz.service";

async function requireUser() {
  const session = await auth();
  const id = (session?.user as { id?: string } | undefined)?.id;
  if (!id) redirect("/login");
  return id;
}

// Quick-start the intro assessment (no config needed).
export async function startIntroQuizAction() {
  const userId = await requireUser();
  const quiz = await startIntroQuiz(userId);
  redirect(`/quiz/${quiz.id}`);
}

const buildSchema = z.object({
  type: z.enum(["ADAPTIVE", "WEAK_TOPICS", "RANDOM", "HARD", "NORMAL"]),
  size: z.coerce.number().int().min(RATING.MIN_QUIZ_SIZE).max(RATING.MAX_QUIZ_SIZE),
  topicIds: z.array(z.string()).default([]),
  subjectIds: z.array(z.string()).default([]),
  // "Surprise me": server picks several random subjects to build the quiz.
  randomSubjects: z.boolean().default(false),
});

export async function startQuizAction(input: unknown) {
  const userId = await requireUser();
  const cfg = buildSchema.parse(input);

  let subjectIds = cfg.subjectIds;
  if (cfg.randomSubjects) {
    const subjects = await prisma.subject.findMany({ select: { id: true } });
    const shuffled = subjects.map((s) => s.id).sort(() => Math.random() - 0.5);
    // Pick a random handful (2..4) of subjects to span.
    const n = Math.min(shuffled.length, 2 + Math.floor(Math.random() * 3));
    subjectIds = shuffled.slice(0, n);
  }

  const quiz = await startQuiz(userId, {
    type: cfg.type,
    size: cfg.size,
    topicIds: cfg.topicIds,
    subjectIds,
  });
  redirect(`/quiz/${quiz.id}`);
}

const submitSchema = z.object({
  quizId: z.string(),
  durationMs: z.number().int().nonnegative().optional(),
  answers: z.array(
    z.object({
      questionId: z.string(),
      selected: z.enum(["A", "B", "C", "D"]).nullable(),
      solveMs: z.number().int().nonnegative(),
    }),
  ),
});

export async function submitQuizAction(input: {
  quizId: string;
  durationMs?: number;
  answers: SubmittedAnswer[];
}) {
  const userId = await requireUser();
  const parsed = submitSchema.parse(input);
  const result = await submitQuiz(parsed.quizId, userId, parsed.answers, parsed.durationMs ?? 0);
  revalidatePath("/dashboard");
  return result;
}

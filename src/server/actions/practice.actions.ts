"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { RATING } from "@/lib/rating/config";
import { auth } from "@/lib/auth";
import {
  startPracticeSession,
  recordPracticeAnswer,
  endPracticeSession,
  type PracticeSession,
  type PracticeAnswerResult,
  type PracticeEndResult,
} from "@/server/services/practice.service";

async function requireUser() {
  const session = await auth();
  const id = (session?.user as { id?: string } | undefined)?.id;
  if (!id) redirect("/login");
  return id;
}

const startSchema = z.object({
  type: z.enum(["ADAPTIVE", "WEAK_TOPICS", "RANDOM", "HARD", "NORMAL"]),
  size: z.coerce.number().int().min(RATING.MIN_QUIZ_SIZE).max(RATING.MAX_QUIZ_SIZE),
  topicIds: z.array(z.string()).default([]),
  subjectIds: z.array(z.string()).default([]),
  randomSubjects: z.boolean().default(false),
});

/**
 * Start a persisted practice session. Same options as a quiz (type, size, topic
 * filters, "surprise me"). Returns the session id + questions for the runner.
 */
export async function startPracticeAction(input: unknown): Promise<PracticeSession> {
  const userId = await requireUser();
  const cfg = startSchema.parse(input);

  let subjectIds = cfg.subjectIds;
  if (cfg.randomSubjects) {
    const subjects = await prisma.subject.findMany({ select: { id: true } });
    const shuffled = subjects.map((s) => s.id).sort(() => Math.random() - 0.5);
    const n = Math.min(shuffled.length, 2 + Math.floor(Math.random() * 3));
    subjectIds = shuffled.slice(0, n);
  }

  return startPracticeSession(userId, {
    type: cfg.type,
    size: cfg.size,
    topicIds: cfg.randomSubjects ? [] : cfg.topicIds,
    subjectIds,
  });
}

const recordSchema = z.object({
  quizId: z.string(),
  questionId: z.string(),
  selected: z.enum(["A", "B", "C", "D"]).nullable(),
  solveMs: z.number().int().nonnegative(),
});

/** Record a single practice answer (persists attempt + feeds the knowledge graph). */
export async function recordPracticeAnswerAction(
  input: unknown,
): Promise<PracticeAnswerResult> {
  const userId = await requireUser();
  const p = recordSchema.parse(input);
  return recordPracticeAnswer(p.quizId, userId, p.questionId, p.selected, p.solveMs);
}

const endSchema = z.object({
  quizId: z.string(),
  durationMs: z.number().int().nonnegative().default(0),
});

/** Finish a practice session, apply its rating impact and refresh stats views. */
export async function endPracticeAction(input: unknown): Promise<PracticeEndResult> {
  const userId = await requireUser();
  const p = endSchema.parse(input);
  const result = await endPracticeSession(p.quizId, userId, p.durationMs);
  revalidatePath("/dashboard");
  revalidatePath("/analytics");
  return result;
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin";
import { createSubject } from "@/server/services/subject.service";
import { audit } from "@/server/services/audit.service";
import {
  applyProposal,
  applyAllForJob,
  moveTopic,
  mergeTopic,
  renameTopic,
} from "@/server/services/topic.service";
import {
  enqueueTopicGeneration,
  enqueueQuestionGeneration,
  enqueueQuestionRegrade,
  enqueueTopicReorg,
} from "@/workers/queues";

// Every action below mutates the control plane — each guards with requireAdmin()
// so the backend enforces admin access independently of any UI gating.

export async function createSubjectAction(_prev: unknown, formData: FormData) {
  await requireAdmin();
  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim() || undefined;
  if (name.length < 2) return { error: "Subject name too short" };
  try {
    await createSubject(name, description);
  } catch {
    return { error: "Subject already exists" };
  }
  revalidatePath("/admin/subjects");
  return { ok: true };
}

export async function generateTopicsAction(subjectId: string) {
  await requireAdmin();
  const job = await prisma.topicGenerationJob.create({
    data: { subjectId, status: "QUEUED" },
  });
  await enqueueTopicGeneration({ jobId: job.id, subjectId });
  await audit({ action: "topics.enqueued", entityType: "subject", entityId: subjectId });
  revalidatePath("/admin/subjects");
  revalidatePath("/admin/topics");
  return { ok: true, jobId: job.id };
}

const genSchema = z
  .object({
    mode: z.enum(["GLOBAL", "SUBJECT"]),
    subjectId: z.string().optional().nullable(),
    requested: z.coerce.number().int().min(1).max(500),
    minDifficulty: z.coerce.number().int().min(600).max(3200).optional(),
    maxDifficulty: z.coerce.number().int().min(600).max(3200).optional(),
  })
  .refine(
    (v) =>
      v.minDifficulty === undefined ||
      v.maxDifficulty === undefined ||
      v.minDifficulty <= v.maxDifficulty,
    { message: "minDifficulty must be ≤ maxDifficulty", path: ["maxDifficulty"] },
  );

export async function generateQuestionsAction(input: {
  mode: "GLOBAL" | "SUBJECT";
  subjectId?: string | null;
  requested: number;
  minDifficulty?: number;
  maxDifficulty?: number;
}) {
  await requireAdmin();
  const { mode, subjectId, requested, minDifficulty, maxDifficulty } = genSchema.parse(input);
  const job = await prisma.questionGenerationJob.create({
    data: {
      mode,
      subjectId: mode === "SUBJECT" ? subjectId : null,
      requested,
      minDifficulty: minDifficulty ?? null,
      maxDifficulty: maxDifficulty ?? null,
      status: "QUEUED",
    },
  });
  await enqueueQuestionGeneration({ jobId: job.id });
  await audit({
    action: "questions.enqueued",
    entityType: "questionGenerationJob",
    entityId: job.id,
    metadata: { mode, requested, minDifficulty, maxDifficulty },
  });
  revalidatePath("/admin/questions");
  return { ok: true, jobId: job.id };
}

const regradeSchema = z.object({
  subjectId: z.string().optional().nullable(),
});

/**
 * Re-grade existing questions' difficulty against the current rubric. Scoped to
 * a subject or the whole bank. Runs in the background (one AI call per question).
 */
export async function regradeQuestionsAction(input: { subjectId?: string | null }) {
  await requireAdmin();
  const { subjectId } = regradeSchema.parse(input);
  const job = await prisma.questionRegradeJob.create({
    data: { subjectId: subjectId || null, status: "QUEUED" },
  });
  await enqueueQuestionRegrade({ jobId: job.id });
  await audit({
    action: "questions.regrade_enqueued",
    entityType: "questionRegradeJob",
    entityId: job.id,
    metadata: { subjectId: subjectId || null },
  });
  revalidatePath("/admin/questions");
  return { ok: true, jobId: job.id };
}

const approveAllSchema = z.object({
  subjectId: z.string().optional(),
  q: z.string().optional(),
  minD: z.coerce.number().int().optional(),
  maxD: z.coerce.number().int().optional(),
});

/**
 * Bulk-approve every PENDING question matching the admin's current filters.
 * Scoped to PENDING so it never silently re-approves rejected items.
 */
export async function approveAllAction(input: {
  subjectId?: string;
  q?: string;
  minD?: number;
  maxD?: number;
}) {
  await requireAdmin();
  const f = approveAllSchema.parse(input);
  const where: Prisma.QuestionWhereInput = { status: "PENDING" };
  if (f.subjectId) where.subjectId = f.subjectId;
  if (f.q) where.question = { contains: f.q, mode: "insensitive" };
  if (f.minD !== undefined || f.maxD !== undefined) {
    where.difficulty = { gte: f.minD, lte: f.maxD };
  }

  const res = await prisma.question.updateMany({ where, data: { status: "APPROVED" } });
  await audit({
    action: "questions.approve_all",
    entityType: "question",
    metadata: { count: res.count, ...f },
  });
  revalidatePath("/admin/questions");
  return { ok: true, count: res.count };
}

export async function reviewQuestionAction(
  questionId: string,
  decision: "APPROVED" | "REJECTED",
) {
  await requireAdmin();
  await prisma.question.update({
    where: { id: questionId },
    data: { status: decision },
  });
  await audit({
    action: `question.${decision.toLowerCase()}`,
    entityType: "question",
    entityId: questionId,
  });
  revalidatePath("/admin/questions");
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Topic reorganization — AI scan + review/apply + manual move/merge/rename.
// ---------------------------------------------------------------------------

function revalidateTopics() {
  revalidatePath("/admin/topics");
  revalidatePath("/admin/subjects");
}

const scanSchema = z.object({
  scope: z.enum(["GLOBAL", "SUBJECT"]),
  subjectId: z.string().optional().nullable(),
});

export async function scanTopicsAction(input: { scope: "GLOBAL" | "SUBJECT"; subjectId?: string | null }) {
  await requireAdmin();
  const { scope, subjectId } = scanSchema.parse(input);
  const job = await prisma.topicReorgJob.create({
    data: { scope, subjectId: scope === "SUBJECT" ? subjectId : null, status: "QUEUED" },
  });
  await enqueueTopicReorg({ jobId: job.id });
  await audit({
    action: "topics.reorg_enqueued",
    entityType: "topicReorgJob",
    entityId: job.id,
    metadata: { scope, subjectId: subjectId ?? null },
  });
  revalidateTopics();
  return { ok: true, jobId: job.id };
}

export async function applyReorgProposalAction(proposalId: string) {
  await requireAdmin();
  try {
    await applyProposal(proposalId);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Failed to apply proposal." };
  }
  revalidateTopics();
  return { ok: true };
}

export async function rejectReorgProposalAction(proposalId: string) {
  await requireAdmin();
  await prisma.topicReorgProposal.update({
    where: { id: proposalId },
    data: { status: "REJECTED" },
  });
  revalidateTopics();
  return { ok: true };
}

export async function applyAllReorgAction(jobId: string) {
  await requireAdmin();
  const res = await applyAllForJob(jobId);
  await audit({
    action: "topics.reorg_applied",
    entityType: "topicReorgJob",
    entityId: jobId,
    metadata: res,
  });
  revalidateTopics();
  return { ok: true, ...res };
}

export async function moveTopicAction(topicId: string, toSubjectId: string) {
  await requireAdmin();
  try {
    await moveTopic(topicId, toSubjectId);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Failed to move topic." };
  }
  revalidateTopics();
  return { ok: true };
}

export async function mergeTopicAction(sourceId: string, targetId: string) {
  await requireAdmin();
  try {
    await mergeTopic(sourceId, targetId);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Failed to merge topic." };
  }
  revalidateTopics();
  return { ok: true };
}

export async function renameTopicAction(topicId: string, name: string) {
  await requireAdmin();
  try {
    await renameTopic(topicId, name);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Failed to rename topic." };
  }
  revalidateTopics();
  return { ok: true };
}

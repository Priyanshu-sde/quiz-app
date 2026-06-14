import { prisma } from "@/lib/prisma";
import { env } from "@/lib/env";
import { AI_MODEL } from "@/lib/ai/anthropic";
import { discoverTopics } from "@/lib/ai/agents/topic-discovery";
import {
  generateQuestions,
  embeddingText,
} from "@/lib/ai/agents/question-generator";
import { regradeQuestion } from "@/lib/ai/agents/question-regrader";
import { reviewQuestion } from "@/lib/ai/agents/question-reviewer";
import { embed } from "@/lib/ai/embeddings";
import { isDuplicate } from "@/lib/ai/similarity";
import { mapWithConcurrency } from "@/lib/ai/concurrency";
import {
  createQuestionWithEmbedding,
  recentStemsForTopic,
} from "@/server/repositories/question.repo";
import { audit } from "./audit.service";

// ---------------------------------------------------------------------------
// Topic discovery
// ---------------------------------------------------------------------------

export async function runTopicDiscovery(jobId: string, subjectId: string) {
  await prisma.topicGenerationJob.update({
    where: { id: jobId },
    data: { status: "RUNNING" },
  });

  try {
    const subject = await prisma.subject.findUniqueOrThrow({ where: { id: subjectId } });
    const { topics } = await discoverTopics(subject.name);

    let created = 0;
    for (const t of topics) {
      const res = await prisma.topic.upsert({
        where: { subjectId_name: { subjectId, name: t.name.trim() } },
        create: {
          subjectId,
          name: t.name.trim(),
          importanceScore: t.importanceScore,
          frequencyScore: t.frequencyScore,
        },
        update: {
          importanceScore: t.importanceScore,
          frequencyScore: t.frequencyScore,
        },
        select: { createdAt: true, updatedAt: true },
      });
      if (res.createdAt.getTime() === res.updatedAt.getTime()) created++;
    }

    await prisma.topicGenerationJob.update({
      where: { id: jobId },
      data: { status: "COMPLETED", topicsCreated: created },
    });
    await audit({
      action: "topics.generated",
      entityType: "subject",
      entityId: subjectId,
      metadata: { created, total: topics.length },
    });
  } catch (e) {
    await prisma.topicGenerationJob.update({
      where: { id: jobId },
      data: { status: "FAILED", error: String(e) },
    });
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Question generation
// ---------------------------------------------------------------------------

interface PlanItem {
  subjectId: string;
  subjectName: string;
  topicId: string;
  topicName: string;
  count: number;
}

/**
 * Build a generation plan. Priority is given to high-frequency topics that
 * currently have few questions — preventing topic imbalance.
 */
async function buildPlan(
  mode: "GLOBAL" | "SUBJECT",
  requested: number,
  subjectId?: string | null,
): Promise<PlanItem[]> {
  const topics = await prisma.topic.findMany({
    where: mode === "SUBJECT" && subjectId ? { subjectId } : {},
    include: {
      subject: { select: { name: true } },
      // Coverage = usable questions only; rejected ones don't make a topic "covered".
      _count: { select: { questions: { where: { status: { not: "REJECTED" } } } } },
    },
  });
  if (topics.length === 0) return [];

  // Priority weight: frequency/importance, strongly boosted for thin/empty topics.
  const scored = topics.map((t) => {
    const coverage = t._count.questions;
    const freq = t.frequencyScore / 100;
    const importance = t.importanceScore / 100;
    const deficit = 1 / (1 + coverage); // few questions -> high
    // Topics with NO questions get the biggest leg up, then very thin ones.
    const emptyBonus = coverage === 0 ? 2.5 : coverage < 3 ? 1.5 : 1.0;
    const weight = (freq * 0.6 + importance * 0.4) * (0.4 + deficit) * emptyBonus;
    return { t, weight };
  });

  const totalWeight = scored.reduce((s, x) => s + x.weight, 0) || 1;

  const plan: PlanItem[] = scored.map(({ t, weight }) => ({
    subjectId: t.subjectId,
    subjectName: t.subject.name,
    topicId: t.id,
    topicName: t.name,
    count: Math.max(0, Math.round((weight / totalWeight) * requested)),
  }));

  // Fix rounding drift so counts sum to `requested`.
  let diff = requested - plan.reduce((s, p) => s + p.count, 0);
  plan.sort((a, b) => b.count - a.count);
  for (let i = 0; diff !== 0 && plan.length > 0; i = (i + 1) % plan.length) {
    if (diff > 0) {
      plan[i].count++;
      diff--;
    } else if (plan[i].count > 0) {
      plan[i].count--;
      diff++;
    }
  }
  return plan.filter((p) => p.count > 0);
}

// How many MCQs to request per Claude call, and how many calls run at once.
const BATCH_SIZE = 5;
const GEN_CONCURRENCY = 4;

function isAuthError(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  return status === 401 || status === 403;
}

/**
 * Spread `count` target difficulties across [minD, maxD] so a topic gets even
 * coverage of the band (with light jitter) instead of clustering randomly.
 */
function spreadTargets(count: number, minD: number, maxD: number): number[] {
  const span = Math.max(0, maxD - minD);
  if (count <= 1) return [Math.round(minD + span / 2)];
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const base = minD + (span * i) / (count - 1);
    const jitter = (Math.random() - 0.5) * (span / count);
    out.push(Math.min(maxD, Math.max(minD, Math.round(base + jitter))));
  }
  return out;
}

interface BatchTask {
  item: PlanItem;
  targets: number[];
}

export async function runQuestionGeneration(jobId: string) {
  const job = await prisma.questionGenerationJob.update({
    where: { id: jobId },
    data: { status: "RUNNING" },
  });

  try {
    const plan = await buildPlan(job.mode, job.requested, job.subjectId);
    // Target difficulty band — admin-configurable, defaults to a broad interview range.
    const minD = job.minDifficulty ?? 900;
    const maxD = job.maxDifficulty ?? 2500;

    // Per-topic context: frequency score + a mutable avoid-list (recent stems).
    const freqByTopic = new Map<string, number>();
    const avoidByTopic = new Map<string, string[]>();
    await Promise.all(
      plan.map(async (item) => {
        const topic = await prisma.topic.findUniqueOrThrow({
          where: { id: item.topicId },
          select: { frequencyScore: true },
        });
        freqByTopic.set(item.topicId, topic.frequencyScore);
        avoidByTopic.set(item.topicId, await recentStemsForTopic(item.topicId, 6));
      }),
    );

    // Flatten the plan into batch tasks (≤ BATCH_SIZE MCQs each), spreading
    // each topic's difficulty targets across the requested band.
    const tasks: BatchTask[] = [];
    for (const item of plan) {
      const targets = spreadTargets(item.count, minD, maxD);
      for (let i = 0; i < targets.length; i += BATCH_SIZE) {
        tasks.push({ item, targets: targets.slice(i, i + BATCH_SIZE) });
      }
    }

    let generated = 0;
    let rejected = 0;
    let duplicates = 0;
    let lastFlush = 0;
    const flush = async (force = false) => {
      const done = generated + rejected + duplicates;
      if (force || done - lastFlush >= 5) {
        lastFlush = done;
        await prisma.questionGenerationJob.update({
          where: { id: jobId },
          data: { generated, rejected, duplicates },
        });
      }
    };

    await mapWithConcurrency(tasks, GEN_CONCURRENCY, async (task) => {
      const { item, targets } = task;
      const avoid = avoidByTopic.get(item.topicId) ?? [];

      let mcqs;
      try {
        mcqs = await generateQuestions({
          subject: item.subjectName,
          topic: item.topicName,
          targets,
          avoidHints: avoid.slice(0, 6),
        });
      } catch (err) {
        // Auth/permission errors won't fix themselves — abort the whole job.
        if (isAuthError(err)) {
          throw new Error(
            `Anthropic auth failed: check ANTHROPIC_API_KEY. ${(err as Error).message}`,
          );
        }
        rejected += targets.length;
        console.error("[gen] batch failed:", err);
        await flush();
        return;
      }

      // Anything the model under-delivered counts as rejected.
      rejected += Math.max(0, targets.length - mcqs.length);
      if (mcqs.length === 0) {
        await flush();
        return;
      }

      // One Voyage call for the whole batch.
      let vectors: number[][];
      try {
        vectors = await embed(mcqs.map(embeddingText), "document");
      } catch (err) {
        rejected += mcqs.length;
        console.error("[gen] embed failed:", err);
        await flush();
        return;
      }

      const freq = freqByTopic.get(item.topicId) ?? 50;
      for (let k = 0; k < mcqs.length; k++) {
        const mcq = mcqs[k];
        const vec = vectors[k];
        try {
          const { duplicate } = await isDuplicate(
            vec,
            env.SIMILARITY_THRESHOLD,
            item.subjectId,
          );
          if (duplicate) {
            duplicates++;
            continue;
          }

          // Auto-review with the small model. APPROVE → serve immediately;
          // REJECT → store as REJECTED (kept for dedup + admin visibility);
          // a review error falls back to PENDING for human review.
          let status: "APPROVED" | "REJECTED" | "PENDING" = "PENDING";
          try {
            const verdict = await reviewQuestion(mcq);
            status = verdict.approved ? "APPROVED" : "REJECTED";
            if (!verdict.approved) {
              console.warn(
                `[gen] AI-rejected (${item.topicName}): ${verdict.reason}`,
              );
            }
          } catch (err) {
            if (isAuthError(err)) throw err; // bubble to the outer catch → abort job
            console.error("[gen] review failed, leaving PENDING:", err);
          }

          await createQuestionWithEmbedding({
            subjectId: item.subjectId,
            topicId: item.topicId,
            mcq,
            embedding: vec,
            frequencyScore: freq,
            sourceModel: AI_MODEL,
            status,
          });
          if (status === "REJECTED") rejected++;
          else generated++; // APPROVED or PENDING — a usable stored question
          // Steer later batches for this topic away from what we just wrote.
          avoid.unshift(mcq.question);
        } catch (err) {
          if (isAuthError(err)) throw err;
          rejected++;
          console.error("[gen] persist failed:", err);
        }
      }
      await flush();
    });

    await prisma.questionGenerationJob.update({
      where: { id: jobId },
      data: { status: "COMPLETED", generated, rejected, duplicates },
    });
    await audit({
      action: "questions.generated",
      entityType: "questionGenerationJob",
      entityId: jobId,
      metadata: { generated, rejected, duplicates, mode: job.mode },
    });
  } catch (e) {
    await prisma.questionGenerationJob.update({
      where: { id: jobId },
      data: { status: "FAILED", error: String(e) },
    });
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Question re-grading — re-assess existing questions' difficulty against the
// current rubric (the original generation over-rated many of them).
// ---------------------------------------------------------------------------

export async function runQuestionRegrade(jobId: string) {
  const job = await prisma.questionRegradeJob.update({
    where: { id: jobId },
    data: { status: "RUNNING" },
  });

  try {
    // Scope: a subject or the whole bank; skip rejected questions.
    const where = {
      status: { not: "REJECTED" as const },
      ...(job.subjectId ? { subjectId: job.subjectId } : {}),
    };

    const questions = await prisma.question.findMany({
      where,
      select: {
        id: true,
        difficulty: true,
        question: true,
        optionA: true,
        optionB: true,
        optionC: true,
        optionD: true,
        correctAnswer: true,
        explanation: true,
        subject: { select: { name: true } },
        topic: { select: { name: true } },
      },
    });

    await prisma.questionRegradeJob.update({
      where: { id: jobId },
      data: { total: questions.length },
    });

    let processed = 0;
    let updated = 0;
    let failed = 0;

    for (const q of questions) {
      try {
        const { difficulty } = await regradeQuestion({
          subject: q.subject.name,
          topic: q.topic.name,
          question: q.question,
          optionA: q.optionA,
          optionB: q.optionB,
          optionC: q.optionC,
          optionD: q.optionD,
          correctAnswer: q.correctAnswer,
          explanation: q.explanation,
        });

        if (difficulty !== q.difficulty) {
          await prisma.question.update({
            where: { id: q.id },
            data: { difficulty },
          });
          updated++;
        }
      } catch (err) {
        // Auth/permission errors won't fix themselves — abort the whole job.
        const status = (err as { status?: number })?.status;
        if (status === 401 || status === 403) {
          throw new Error(
            `Anthropic auth failed (${status}): check ANTHROPIC_API_KEY. ${(err as Error).message}`,
          );
        }
        failed++;
        console.error("[regrade] question failed:", q.id, err);
      }

      processed++;
      if (processed % 5 === 0) {
        await prisma.questionRegradeJob.update({
          where: { id: jobId },
          data: { processed, updated, failed },
        });
      }
    }

    await prisma.questionRegradeJob.update({
      where: { id: jobId },
      data: { status: "COMPLETED", processed, updated, failed },
    });
    await audit({
      action: "questions.regraded",
      entityType: "questionRegradeJob",
      entityId: jobId,
      metadata: { total: questions.length, updated, failed, subjectId: job.subjectId },
    });
  } catch (e) {
    await prisma.questionRegradeJob.update({
      where: { id: jobId },
      data: { status: "FAILED", error: String(e) },
    });
    throw e;
  }
}

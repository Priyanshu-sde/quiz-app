import { prisma } from "@/lib/prisma";
import { env } from "@/lib/env";
import { AI_MODEL } from "@/lib/ai/anthropic";
import { discoverTopics } from "@/lib/ai/agents/topic-discovery";
import {
  generateQuestion,
  embeddingText,
} from "@/lib/ai/agents/question-generator";
import { regradeQuestion } from "@/lib/ai/agents/question-regrader";
import { embedOne } from "@/lib/ai/embeddings";
import { isDuplicate } from "@/lib/ai/similarity";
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
    include: { subject: { select: { name: true } }, _count: { select: { questions: true } } },
  });
  if (topics.length === 0) return [];

  // priority weight: frequency emphasised, reduced by existing coverage.
  const scored = topics.map((t) => {
    const coverage = t._count.questions;
    const freq = t.frequencyScore / 100;
    const importance = t.importanceScore / 100;
    const deficit = 1 / (1 + coverage); // few questions -> high
    const weight = (freq * 0.6 + importance * 0.4) * (0.4 + deficit);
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
    const span = Math.max(0, maxD - minD);
    let generated = 0;
    let rejected = 0;
    let duplicates = 0;

    for (const item of plan) {
      const avoid = await recentStemsForTopic(item.topicId, 6);
      const topic = await prisma.topic.findUniqueOrThrow({
        where: { id: item.topicId },
        select: { frequencyScore: true },
      });

      for (let i = 0; i < item.count; i++) {
        // Difficulty target: sampled within the admin-requested band.
        const target = minD + Math.floor(Math.random() * (span + 1));
        try {
          const mcq = await generateQuestion({
            subject: item.subjectName,
            topic: item.topicName,
            targetDifficulty: target,
            avoidHints: avoid,
          });

          const vec = await embedOne(embeddingText(mcq), "document");
          const { duplicate, topMatch } = await isDuplicate(
            vec,
            env.SIMILARITY_THRESHOLD,
            item.subjectId,
          );

          if (duplicate) {
            duplicates++;
            continue;
          }

          await createQuestionWithEmbedding({
            subjectId: item.subjectId,
            topicId: item.topicId,
            mcq,
            embedding: vec,
            frequencyScore: topic.frequencyScore,
            sourceModel: AI_MODEL,
            status: "PENDING",
          });
          generated++;
          avoid.unshift(mcq.question);
          void topMatch;
        } catch (err) {
          // Auth/permission errors won't fix themselves — abort the whole job.
          const status = (err as { status?: number })?.status;
          if (status === 401 || status === 403) {
            throw new Error(
              `Anthropic auth failed (${status}): check ANTHROPIC_API_KEY. ${(err as Error).message}`,
            );
          }
          rejected++;
          console.error("[gen] question failed:", err);
        }

        // Periodically flush progress for admin UI.
        if ((generated + rejected + duplicates) % 5 === 0) {
          await prisma.questionGenerationJob.update({
            where: { id: jobId },
            data: { generated, rejected, duplicates },
          });
        }
      }
    }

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

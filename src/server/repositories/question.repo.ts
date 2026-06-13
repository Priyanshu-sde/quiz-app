import { prisma } from "@/lib/prisma";
import { toVectorLiteral } from "@/lib/ai/embeddings";
import type { GeneratedMCQ } from "@/lib/ai/agents/question-generator";

export interface CreateQuestionInput {
  subjectId: string;
  topicId: string;
  mcq: GeneratedMCQ;
  embedding: number[];
  frequencyScore: number;
  sourceModel: string;
  status?: "PENDING" | "APPROVED" | "REJECTED";
}

/**
 * Persist a generated question + its pgvector embedding.
 * Prisma can't write the Unsupported vector column directly, so we create the
 * row then patch the embedding via raw SQL in a single transaction.
 */
export async function createQuestionWithEmbedding(
  input: CreateQuestionInput,
): Promise<string> {
  const { mcq } = input;
  return prisma.$transaction(async (tx) => {
    const q = await tx.question.create({
      data: {
        subjectId: input.subjectId,
        topicId: input.topicId,
        difficulty: mcq.difficulty,
        question: mcq.question,
        optionA: mcq.optionA,
        optionB: mcq.optionB,
        optionC: mcq.optionC,
        optionD: mcq.optionD,
        correctAnswer: mcq.correctAnswer,
        explanation: mcq.explanation,
        tags: mcq.tags,
        frequencyScore: input.frequencyScore,
        sourceModel: input.sourceModel,
        status: input.status ?? "PENDING",
      },
      select: { id: true },
    });

    await tx.$executeRawUnsafe(
      `UPDATE questions SET embedding = $1::vector WHERE id = $2`,
      toVectorLiteral(input.embedding),
      q.id,
    );
    return q.id;
  });
}

export async function recentStemsForTopic(topicId: string, limit = 8): Promise<string[]> {
  const rows = await prisma.question.findMany({
    where: { topicId },
    select: { question: true },
    orderBy: { generatedAt: "desc" },
    take: limit,
  });
  return rows.map((r) => r.question);
}

export async function topicQuestionCounts(subjectId: string) {
  return prisma.question.groupBy({
    by: ["topicId"],
    where: { subjectId, status: { in: ["APPROVED", "PENDING"] } },
    _count: { _all: true },
  });
}

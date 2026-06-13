import { prisma } from "@/lib/prisma";
import { toVectorLiteral } from "./embeddings";

export interface SimilarHit {
  id: string;
  similarity: number; // cosine similarity 0..1
}

/**
 * Nearest-neighbour search over question embeddings via pgvector.
 * Returns the closest stored questions by cosine similarity.
 */
export async function findSimilarQuestions(
  embedding: number[],
  limit = 5,
  subjectId?: string,
): Promise<SimilarHit[]> {
  const vec = toVectorLiteral(embedding);
  // `<=>` is cosine distance; similarity = 1 - distance.
  const where = subjectId ? `AND "subjectId" = $2` : "";
  const params: unknown[] = [vec];
  if (subjectId) params.push(subjectId);

  const rows = await prisma.$queryRawUnsafe<
    { id: string; similarity: number }[]
  >(
    `SELECT id, 1 - (embedding <=> $1::vector) AS similarity
       FROM questions
      WHERE embedding IS NOT NULL ${where}
      ORDER BY embedding <=> $1::vector
      LIMIT ${Math.max(1, Math.floor(limit))}`,
    ...params,
  );

  return rows.map((r) => ({ id: r.id, similarity: Number(r.similarity) }));
}

export async function isDuplicate(
  embedding: number[],
  threshold: number,
  subjectId?: string,
): Promise<{ duplicate: boolean; topMatch?: SimilarHit }> {
  const hits = await findSimilarQuestions(embedding, 3, subjectId);
  const top = hits[0];
  return { duplicate: !!top && top.similarity >= threshold, topMatch: top };
}

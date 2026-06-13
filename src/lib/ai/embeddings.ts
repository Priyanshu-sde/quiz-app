import { env } from "@/lib/env";

const VOYAGE_URL = "https://api.voyageai.com/v1/embeddings";

interface VoyageResponse {
  data: { embedding: number[]; index: number }[];
  model: string;
  usage: { total_tokens: number };
}

/**
 * Generate embeddings via Voyage AI.
 * `input_type` distinguishes stored "document" vectors from "query" vectors —
 * Voyage recommends matching the type to the use case for best retrieval.
 */
export async function embed(
  texts: string[],
  inputType: "document" | "query" = "document",
): Promise<number[][]> {
  if (texts.length === 0) return [];

  const res = await fetch(VOYAGE_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${env.VOYAGE_API_KEY}`,
    },
    body: JSON.stringify({
      input: texts,
      model: env.VOYAGE_MODEL,
      input_type: inputType,
      output_dimension: env.EMBEDDING_DIM,
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Voyage embedding failed (${res.status}): ${body}`);
  }

  const json = (await res.json()) as VoyageResponse;
  return json.data
    .sort((a, b) => a.index - b.index)
    .map((d) => d.embedding);
}

export async function embedOne(
  text: string,
  inputType: "document" | "query" = "document",
): Promise<number[]> {
  const [v] = await embed([text], inputType);
  return v;
}

// pgvector literal format: "[0.1,0.2,...]"
export function toVectorLiteral(v: number[]): string {
  return `[${v.join(",")}]`;
}

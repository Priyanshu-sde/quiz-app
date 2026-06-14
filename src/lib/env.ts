import { z } from "zod";

// Validate environment once at module load. Throws early on misconfiguration.
const schema = z.object({
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url().default("redis://localhost:6379"),
  AUTH_SECRET: z.string().min(16),
  AUTH_TRUST_HOST: z.string().optional(),

  ANTHROPIC_API_KEY: z.string().min(1),
  ANTHROPIC_MODEL: z.string().default("claude-opus-4-8"),
  // Small, fast model used to auto-review generated questions for correctness.
  ANTHROPIC_REVIEW_MODEL: z.string().default("claude-haiku-4-5"),

  VOYAGE_API_KEY: z.string().min(1),
  VOYAGE_MODEL: z.string().default("voyage-3.5"),
  EMBEDDING_DIM: z.coerce.number().int().positive().default(1024),

  SIMILARITY_THRESHOLD: z.coerce.number().min(0).max(1).default(0.92),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
});

// During `next build` the AI keys may be absent; allow a lenient parse there.
const isBuildPhase = process.env.NEXT_PHASE === "phase-production-build";

function load() {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    if (isBuildPhase) {
      // Don't fail the build; runtime will re-validate.
      return process.env as unknown as z.infer<typeof schema>;
    }
    console.error("❌ Invalid environment variables:", parsed.error.flatten().fieldErrors);
    throw new Error("Invalid environment configuration");
  }
  return parsed.data;
}

export const env = load();

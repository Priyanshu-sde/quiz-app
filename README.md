# Ascent — AI-Powered Interview Prep Platform

Adaptive **MCQ-only** interview preparation with an Elo-style skill rating (0–5000).
Built with Next.js 15 (App Router), TypeScript, PostgreSQL + pgvector, Prisma,
Auth.js (credentials), Tailwind + shadcn-style UI, BullMQ + Redis workers,
**Claude (`claude-opus-4-8`)** for generation and **Voyage** for embeddings.

> MCQ-focused by design — no coding editor, code execution, contests, or DSA judge.

## Architecture

```
src/
  app/                 # routes: landing, (auth), (app) dashboard+quiz, admin
  components/          # ui primitives, charts, quiz runner, admin controls
  lib/
    ai/                # anthropic client, voyage embeddings, similarity, agents
    rating/            # Elo engine + tunables (non-linear high-end compression)
    quiz/              # adaptive selection + spaced repetition
    env.ts prisma.ts redis.ts utils.ts
  server/
    repositories/      # data access (vector writes)
    services/          # quiz, generation, stats, subject, audit
    actions/           # server actions (auth, quiz, admin)
  workers/             # BullMQ queues + worker process
prisma/                # schema (14 models) + seed (offline-playable demo bank)
docker/                # Dockerfile
```

### How rating works
- Start 1000, range 0–5000. Each question is an Elo "match" vs its difficulty.
- Hard correct answers gain more; wrong answers cost more. K-factor is high while
  **provisional** (first 5 quizzes), lower once **established**.
- Gains above 2500 are compressed (`gainScale`), so 1000–2500 is common and 4000+ is rare.
- Tunables live in `src/lib/rating/config.ts`.

### Adaptive selection (`src/lib/quiz/selection.ts`)
Considers current rating (difficulty band), topic weakness (EMA accuracy),
question frequency + quality, previously-solved (excluded) and previously-wrong
(spaced repetition), and enforces topic/subject diversity.

### AI pipeline
Topic discovery → per-topic MCQ generation (Claude, structured outputs) →
Voyage embedding → pgvector nearest-neighbour dedup (`SIMILARITY_THRESHOLD`) →
store as `PENDING` for admin review. All run in BullMQ workers.

## Quick start

```bash
cp .env.example .env          # fill ANTHROPIC_API_KEY + VOYAGE_API_KEY
npm install

# 1. Infra (Postgres+pgvector, Redis)
docker compose up -d db redis

# 2. Schema + seed (creates pgvector ext, HNSW index, subjects, demo questions)
npm run db:push
npm run db:seed

# 3. App + worker (two terminals)
npm run dev
npm run worker
```

Open http://localhost:3000 → sign up → take the introductory assessment.
The seed ships an APPROVED demo question bank so quizzes work **without** API keys.

Admin: http://localhost:3000/admin (seeded admin: `admin@ascent.dev` / `admin1234`).
Add subjects → "Discover topics" → "Generate questions" → review/approve.

### Full Docker

```bash
docker compose up --build      # web + worker + db + redis
```

## Scripts
- `npm run dev` / `build` / `start`
- `npm run worker` — BullMQ workers (topic + question generation)
- `npm run db:push` / `db:migrate` / `db:seed` / `db:studio`
- `npm run typecheck` / `lint`

## Notes
- Embeddings use Voyage (`voyage-3.5`, 1024-dim). Change `VOYAGE_MODEL` / `EMBEDDING_DIM`
  in `.env` **and** the `vector(1024)` column in `prisma/schema.prisma` together.
- Admin routes are auth-gated but not role-gated in this scaffold — wire `AdminUser`
  checks into `src/app/admin/layout.tsx` before production.

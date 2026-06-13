import { Worker, type ConnectionOptions } from "bullmq";
import { connection as rawConnection } from "@/lib/redis";

const connection = rawConnection as unknown as ConnectionOptions;
import {
  QUEUE_NAMES,
  type TopicGenJobData,
  type QuestionGenJobData,
  type QuestionRegradeJobData,
  type TopicReorgJobData,
} from "./queues";
import { prisma } from "@/lib/prisma";
import {
  runTopicDiscovery,
  runQuestionGeneration,
  runQuestionRegrade,
} from "@/server/services/generation.service";
import { runTopicReorgScan } from "@/server/services/topic.service";

// AI generation is slow + rate-limited; keep concurrency low.
const CONCURRENCY = 2;

const topicWorker = new Worker<TopicGenJobData>(
  QUEUE_NAMES.TOPIC_GEN,
  async (job) => {
    await prisma.topicGenerationJob.update({
      where: { id: job.data.jobId },
      data: { bullJobId: String(job.id) },
    });
    await runTopicDiscovery(job.data.jobId, job.data.subjectId);
  },
  { connection, concurrency: CONCURRENCY },
);

const questionWorker = new Worker<QuestionGenJobData>(
  QUEUE_NAMES.QUESTION_GEN,
  async (job) => {
    await prisma.questionGenerationJob.update({
      where: { id: job.data.jobId },
      data: { bullJobId: String(job.id) },
    });
    await runQuestionGeneration(job.data.jobId);
  },
  { connection, concurrency: CONCURRENCY },
);

const regradeWorker = new Worker<QuestionRegradeJobData>(
  QUEUE_NAMES.QUESTION_REGRADE,
  async (job) => {
    await prisma.questionRegradeJob.update({
      where: { id: job.data.jobId },
      data: { bullJobId: String(job.id) },
    });
    await runQuestionRegrade(job.data.jobId);
  },
  { connection, concurrency: CONCURRENCY },
);

const reorgWorker = new Worker<TopicReorgJobData>(
  QUEUE_NAMES.TOPIC_REORG,
  async (job) => {
    await prisma.topicReorgJob.update({
      where: { id: job.data.jobId },
      data: { bullJobId: String(job.id) },
    });
    await runTopicReorgScan(job.data.jobId);
  },
  { connection, concurrency: CONCURRENCY },
);

for (const [name, w] of [
  ["topic", topicWorker],
  ["question", questionWorker],
  ["regrade", regradeWorker],
  ["reorg", reorgWorker],
] as const) {
  w.on("completed", (job) => console.log(`✅ [${name}] job ${job.id} completed`));
  w.on("failed", (job, err) =>
    console.error(`❌ [${name}] job ${job?.id} failed:`, err.message),
  );
}

console.log("🛠  Workers running:", Object.values(QUEUE_NAMES).join(", "));

async function shutdown() {
  console.log("Shutting down workers…");
  await Promise.all([
    topicWorker.close(),
    questionWorker.close(),
    regradeWorker.close(),
    reorgWorker.close(),
  ]);
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

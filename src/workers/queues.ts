import { Queue, type ConnectionOptions } from "bullmq";
import { connection as rawConnection } from "@/lib/redis";

// BullMQ bundles its own ioredis copy; cast to bridge the dual-version types.
const connection = rawConnection as unknown as ConnectionOptions;

export const QUEUE_NAMES = {
  TOPIC_GEN: "topic-generation",
  QUESTION_GEN: "question-generation",
  QUESTION_REGRADE: "question-regrade",
  TOPIC_REORG: "topic-reorg",
} as const;

export interface TopicGenJobData {
  jobId: string;
  subjectId: string;
}
export interface QuestionGenJobData {
  jobId: string;
}
export interface QuestionRegradeJobData {
  jobId: string;
}
export interface TopicReorgJobData {
  jobId: string;
}

const defaultJobOpts = {
  attempts: 2,
  backoff: { type: "exponential" as const, delay: 5000 },
  removeOnComplete: 100,
  removeOnFail: 200,
};

export const topicQueue = new Queue<TopicGenJobData>(QUEUE_NAMES.TOPIC_GEN, {
  connection,
  defaultJobOptions: defaultJobOpts,
});

export const questionQueue = new Queue<QuestionGenJobData>(
  QUEUE_NAMES.QUESTION_GEN,
  { connection, defaultJobOptions: defaultJobOpts },
);

export const regradeQueue = new Queue<QuestionRegradeJobData>(
  QUEUE_NAMES.QUESTION_REGRADE,
  { connection, defaultJobOptions: defaultJobOpts },
);

export const reorgQueue = new Queue<TopicReorgJobData>(QUEUE_NAMES.TOPIC_REORG, {
  connection,
  defaultJobOptions: defaultJobOpts,
});

export async function enqueueTopicGeneration(data: TopicGenJobData) {
  return topicQueue.add("discover", data);
}

export async function enqueueQuestionGeneration(data: QuestionGenJobData) {
  return questionQueue.add("generate", data);
}

export async function enqueueQuestionRegrade(data: QuestionRegradeJobData) {
  return regradeQueue.add("regrade", data);
}

export async function enqueueTopicReorg(data: TopicReorgJobData) {
  return reorgQueue.add("reorg", data);
}

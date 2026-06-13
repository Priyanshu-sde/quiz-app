import IORedis, { type Redis } from "ioredis";
import { env } from "./env";

const globalForRedis = globalThis as unknown as { redis: Redis | undefined };

// BullMQ requires maxRetriesPerRequest: null on the connection.
export const connection: Redis =
  globalForRedis.redis ??
  new IORedis(env.REDIS_URL, { maxRetriesPerRequest: null });

if (process.env.NODE_ENV !== "production") globalForRedis.redis = connection;

// Small concurrency + retry helpers for the AI generation pipeline.

/**
 * Run `fn` over `items` with at most `limit` in flight at once, preserving
 * result order. If `fn` throws, the rejection propagates (aborting the run) —
 * callers that want per-item tolerance should catch inside `fn`.
 */
export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function worker(): Promise<void> {
    while (true) {
      const i = cursor++;
      if (i >= items.length) return;
      results[i] = await fn(items[i], i);
    }
  }

  const workers = Array.from(
    { length: Math.min(Math.max(1, limit), items.length || 1) },
    worker,
  );
  await Promise.all(workers);
  return results;
}

const RETRIABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504, 529]);
const FATAL_STATUS = new Set([400, 401, 403, 404]);

interface RetryError {
  status?: number;
  noRetry?: boolean;
}

/**
 * Retry a transient failure with exponential backoff + jitter. Never retries
 * client/auth errors (400/401/403/404) or anything flagged `noRetry`; retries
 * rate-limit/overload/5xx and network errors (no status).
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  opts: {
    retries?: number;
    baseMs?: number;
    onRetry?: (err: unknown, attempt: number, delayMs: number) => void;
  } = {},
): Promise<T> {
  const retries = opts.retries ?? 3;
  const baseMs = opts.baseMs ?? 800;

  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const e = err as RetryError;
      const status = e?.status;
      const fatal = e?.noRetry || (status !== undefined && FATAL_STATUS.has(status));
      const retriable =
        !fatal && (status === undefined || RETRIABLE_STATUS.has(status));

      if (!retriable || attempt >= retries) throw err;

      // Exponential backoff with a little jitter so concurrent callers desync.
      const delay = baseMs * 2 ** attempt + Math.floor(Math.random() * 250);
      opts.onRetry?.(err, attempt + 1, delay);
      await new Promise((r) => setTimeout(r, delay));
    }
  }
}

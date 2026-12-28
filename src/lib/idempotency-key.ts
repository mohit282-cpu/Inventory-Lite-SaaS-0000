/**
 * HTTP Idempotency-Key Response Replay (route layer)
 *
 * Replays the stored response for a repeated `Idempotency-Key` header so
 * client retries and double-submits (double-click, network retry) can never
 * execute the same mutation twice.
 *
 * Distinction from `src/lib/idempotency.ts`: that module guards *financial
 * transactions* (Appwrite-backed distributed records, payload-hash mismatch
 * detection, PROCESSING/COMPLETED states). This module is the lighter
 * route-level twin for non-financial endpoints (contact, newsletter): it
 * deduplicates at the HTTP boundary and replays the exact response.
 *
 * Behavior:
 * - Key is optional: requests without the header pass straight through.
 * - Only 2xx outcomes are stored — failures stay retryable with the same key.
 * - Concurrent duplicates share one in-flight execution (no double work).
 * - Bounded store (MAX_ENTRIES) with TTL eviction, so memory stays constant.
 *
 * Scope note: storage is per-instance (in-memory). On a single instance this
 * is exact; with N instances without sticky routing, replay only dedupes
 * within the instance that first saw the key. See
 * docs/scaling-statelessness-audit.md for the trade-off and mitigations.
 */

interface CachedResponse {
  status: number
  contentType: string | null
  body: ArrayBuffer
  expiresAt: number
}

const completed = new Map<string, CachedResponse>()
const inflight = new Map<string, Promise<CachedResponse>>()

const DEFAULT_TTL_MS = 15 * 60_000 // 15 minutes
const MAX_ENTRIES = 5000
const MAX_KEY_LENGTH = 200

function toResponse(cached: CachedResponse, replayed: boolean): Response {
  const headers: Record<string, string> = {}
  if (cached.contentType) headers['content-type'] = cached.contentType
  if (replayed) headers['idempotency-replayed'] = 'true'
  // Copy the buffer: Response may detach its body source on consumption
  return new Response(cached.body.slice(0), { status: cached.status, headers })
}

function sweep(now: number): void {
  for (const [key, entry] of completed) {
    if (entry.expiresAt <= now) completed.delete(key)
  }
  while (completed.size > MAX_ENTRIES) {
    const oldest = completed.keys().next().value
    if (oldest === undefined) break
    completed.delete(oldest)
  }
}

/** Test hook: clear all stored state. */
export function resetIdempotencyKeyStoreForTests(): void {
  completed.clear()
  inflight.clear()
}

/**
 * Run `handler` unless the same (scope, key) already produced a stored
 * response — in which case that response is replayed with
 * `idempotency-replayed: true`.
 */
export async function withIdempotencyKey(
  scope: string,
  key: string | null | undefined,
  handler: () => Promise<Response>
): Promise<Response> {
  if (!key || !key.trim()) return handler()

  const scoped = `${scope}:${key.trim().slice(0, MAX_KEY_LENGTH)}`

  const cached = completed.get(scoped)
  if (cached) {
    if (cached.expiresAt > Date.now()) return toResponse(cached, true)
    completed.delete(scoped)
  }

  let pending = inflight.get(scoped)
  const isOwner = pending === undefined

  if (!pending) {
    pending = (async () => {
      const res = await handler()
      const entry: CachedResponse = {
        status: res.status,
        contentType: res.headers.get('content-type'),
        body: await res.arrayBuffer(),
        expiresAt: Date.now() + DEFAULT_TTL_MS,
      }
      // Only successful outcomes are replayed; failures must stay retryable
      if (res.status >= 200 && res.status < 300) {
        sweep(Date.now())
        completed.set(scoped, entry)
      }
      return entry
    })()
    inflight.set(scoped, pending)
    // Detached cleanup chain: never masks rejection for real awaiters
    void pending.catch(() => {}).finally(() => inflight.delete(scoped))
  }

  const entry = await pending
  return toResponse(entry, !isOwner)
}

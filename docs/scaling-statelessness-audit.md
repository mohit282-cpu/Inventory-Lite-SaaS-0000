# Scaling & Statelessness Audit

> Scope: every piece of mutable in-process state in the codebase, what happens
> when the app runs on N instances behind a load balancer, and the mitigation
> for each item. Written as part of the production-readiness hardening pass.

## Summary

Request handlers themselves are stateless: auth is an Appwrite-managed
session cookie, persistence is Appwrite/Redis-backed, and no request depends
on data written by a previous request to the same process. The remaining
in-process state is **bounded, best-effort, and degrades gracefully** — the
table below documents exactly how each piece behaves at N instances.

## State inventory

| Component | Location | Multi-instance behavior | Mitigation |
| --- | --- | --- | --- |
| Rate limiter (`src/lib/rate-limiter.ts`) | Local `Map` fast path **+** Appwrite `rate_limits` documents | **Distributed**: every attempt is checked against Appwrite, so all instances share the counter. If the collection is not provisioned, it silently falls back to local-only counting (per-instance limits). | Provision the `rate_limits` collection (see `docs/APPWRITE_SETUP.md`); local Map remains an instant first-line defense. |
| Read cache (`src/lib/cache.ts`) | Redis REST when `REDIS_REST_URL`/`REDIS_REST_TOKEN` are set; otherwise bounded in-memory LRU (1 000 entries) | **Distributed with Redis**; per-instance without it — instances may briefly disagree (bounded by `CACHE_TTL_SECONDS`, default 60 s). | Configure Redis for exact global freshness; TTL bounds staleness otherwise. |
| Idempotency-Key replay (`src/lib/idempotency-key.ts`) | In-memory map (TTL 15 min, max 5 000 keys) | **Per-instance**: a retried request landing on a different instance re-executes instead of replaying. Duplicate *persistence* is still prevented for contact submissions by their content-derived Appwrite document ID. | Sticky sessions at the LB for exact replay, or move the store to Redis (same interface, one backend swap). |
| Financial idempotency (`src/lib/idempotency.ts`, `IdempotencyManager`) | Appwrite `IDEMPOTENCY_KEYS` records + in-process promise memoization | **Distributed**: authoritative PROCESSING/COMPLETED records live in Appwrite, so all instances deduplicate sales/payments/purchases. Fails closed if the store is unavailable. | Provision the `IDEMPOTENCY_KEYS` collection; no further action. |
| Latency metrics (`src/lib/metrics.ts`) | Per-instance ring buffers (500 samples/route) | **Per-instance**: `/api/health?metrics=true` reports the view of whichever instance answered. | Scrape each instance (or aggregate at the LB); p95 per instance is representative when instances are homogeneous. |
| Circuit breakers (`src/lib/circuit-breaker.ts`) | Per-instance state machines | **Per-instance by design**: each instance probes the downstream independently — no coordination needed. | None required. |
| Job queue (`src/lib/job-queue.ts`) | In-process queue | Jobs are neither shared nor durable across instances; lost on restart. | Use for per-request fan-out only; durable jobs need Redis/queue-as-a-service (documented trade-off — zero-infra design). |
| Recent spans (`src/lib/telemetry.ts`) | In-memory ring (200 spans) | Debug aid only; per-instance view. | OTLP export (`OTEL_EXPORTER_OTLP_ENDPOINT`) is the aggregate path. |
| Logger (`src/lib/logger.ts`) | Stateless | Safe: correlation IDs are generated per request (via `src/lib/request-context.ts`). | None required. |
| Auth/session | Appwrite session cookie (`X-Appwrite-Session` / `a_session_*`) | **Stateless**: any instance can validate any session against Appwrite. | None required. |

## What this means operationally

1. **Horizontal scaling is safe today.** No request requires stickiness for
   correctness — only idempotency *replay* and cache *freshness* are
   per-instance conveniences, both bounded by TTLs and backed by
   content-level deduplication (Appwrite document IDs).
2. **Health gating**: `GET /api/ready` (DB reachability) and
   `GET /api/health` (p95/error-rate) are the LB probes; both are
   instrumented and cheap.
3. **To make replay exact**, either enable LB sticky sessions or point the
   idempotency-key store at Redis — it is a self-contained module with a
   single `Map` backend, so the swap is localized to
   `src/lib/idempotency-key.ts`. (Financial operations already use the
   Appwrite-backed `IdempotencyManager` in `src/lib/idempotency.ts`, which is
   distributed by construction.)
4. **Memory stays constant** everywhere: every store is size-bounded
   (LRU/ring buffer/MAX_ENTRIES), so a request flood cannot grow the heap.

## Trade-off rationale

All fallbacks prefer **zero required infrastructure** (Appwrite + optional
Redis) over strict correctness that would need another hosted service. For
this product's scale the bounded-staleness windows (≤ 60 s cache, ≤ 15 min
idempotency) are invisible to users, while the cost stays at zero — and each
swap point (cache backend, idempotency backend) is isolated behind one module.

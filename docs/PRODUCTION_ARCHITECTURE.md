# Production Architecture & Operations Runbook

This document summarizes the production hardening implemented across **Performance, Security, Reliability, UI/UX, and Scalability (1M+ users)**, along with architectural trade-offs and manual infrastructure steps.

## Phase 1: Performance & Optimization
| Capability | Implementation | Notes / Trade-offs |
|---|---|---|
| Redis Caching | `src/lib/cache.ts` | Uses Upstash/Redis REST (`REDIS_REST_URL`, `REDIS_REST_TOKEN`) with a bounded in-memory LRU fallback so dev/tests run with zero external dependencies. |
| Pagination | `src/lib/pagination.ts`, `BaseService.listPaginated()` | Enforces `DEFAULT_PAGE_SIZE = 25` and `MAX_PAGE_SIZE = 100` across cursor/offset queries. |
| Brotli Compression | `next.config.js` (`compress: true`), `deploy/nginx.conf` | Nginx serves Brotli (level 6) with Gzip fallback for API/text assets. |
| Lazy Images & WebP | `public/screenshots/*.webp`, `next.config.js`, `src/components/landing/*` | Screenshots converted to WebP (`-48%` payload). Below-the-fold images set `loading="lazy"`; `hero-dashboard.png` kept for OG/Twitter meta compatibility. |
| N+1 Query Fix | `src/lib/batch-loader.ts` | Microtask `BatchLoader` coalescer + chunked `batchFetchByIds()` (100 IDs/chunk). |
| Debounced Search | `src/hooks/use-debounce.ts`, `src/components/ui/search-input.tsx` | 300ms debounce + automatic `AbortController` cancellation via `onAsyncSearch`. |

## Phase 2: Security Hardening
| Capability | Implementation | Notes / Trade-offs |
|---|---|---|
| Server-Only Secrets | `src/lib/env-server.ts` | Throws immediately if imported in a browser bundle or given a `NEXT_PUBLIC_` secret name. |
| Rate Limiting | `src/lib/rate-limiter.ts` | Sliding-window limiter with trusted proxy IP extraction and `X-RateLimit-*` response headers. |
| Argon2id Hashing | `src/lib/password.ts` | Uses `argon2`/`@node-rs/argon2` (`m=65536, t=3, p=4`) when installed; falls back cleanly to memory-hard `crypto.scrypt` + `timingSafeEqual`. Appwrite-managed accounts already hash passwords server-side. |
| Secure Cookies | `src/lib/cookies.ts` | Sets `HttpOnly`, `Secure` (prod / `SameSite=None`), `SameSite=Lax`, `Path=/`. |
| Injection Prevention | `src/lib/sql-safe.ts` | Parameterized `sqlQuery` tagged template, `assertSafeIdentifier()` allowlist, `sanitizeSearchQuery()`, and pattern detection. |
| RBAC | `src/lib/authorization.ts` | Enforces tenant isolation and granular role permissions (`owner`, `admin`, `staff`, `auditor`). |

## Phase 3: Reliability & Observability
| Capability | Implementation | Notes / Trade-offs |
|---|---|---|
| Automatic Rollbacks | `src/lib/rollback.ts` | Saga/LIFO compensating rollback runner (`withRollback`); logs rollback failures to `operationalLogger`. |
| p95 Latency Monitoring | `src/lib/metrics.ts`, `GET /api/health?metrics=true` | Bounded ring-buffer tracking count, error rate, avg, p50, p95, p99, max per route. |
| API Timeouts | `src/lib/fetch-with-timeout.ts`, `src/lib/async-utils.ts` | `AbortController` fetch timeout + `withTimeout` promise wrapper (3s–5s on health/ready probes). |
| Automated Backups | `scripts/backup-appwrite.ts`, `.github/workflows/backup.yml` | Daily 02:00 UTC gzipped snapshot with 30-day retention pruning. |
| OpenTelemetry Tracing | `src/lib/telemetry.ts` | Zero-dependency W3C `traceparent` propagation & `withSpan`; exports OTLP/HTTP JSON when `OTEL_EXPORTER_OTLP_ENDPOINT` is set. |
| Structured Logging | `src/lib/logger.ts`, `src/lib/observability.ts` | JSON logs in production with correlation IDs and recursive secret/PII redaction. |
| Integration Tests | `src/test/production-hardening.test.ts` | Full suite passes (63 test files, 535 tests). |

### Restore Procedure (Manual Runbook)
1. Download the desired `backup-YYYY-MM-DDTHH-MM-SS-sssZ.json.gz` artifact from GitHub Actions (`appwrite-backup-*`) or your backup bucket.
2. Decompress: `gzip -d backup-*.json.gz`.
3. Restore documents collection-by-collection into a staging Appwrite database first, verify record counts and ledger balances, then promote.

## Phase 4: UI/UX Polish
- **Responsive layouts**: Mobile-first Tailwind grid, collapsible sidebar, mobile drawer, and bottom nav bar.
- **Smooth transitions**: `src/app/app/template.tsx` + `.page-transition-enter` in `src/app/globals.css` (respects `prefers-reduced-motion`).
- **Skeletons & empty states**: `src/components/ui/skeleton.tsx`, `src/components/ui/empty-state.tsx`.
- **Optimistic UI**: `src/hooks/use-optimistic-action.ts` with automatic rollback on failure.
- **CLS prevention**: Explicit `width`/`height` on landing `<Image>` elements and `.cls-safe-media` aspect-ratio helper.
- **PWA isolation**: Standalone PWA launches directly at `/app/dashboard?source=pwa` (`public/manifest.json`, `public/sw.js`, `src/components/auth/route-guard.tsx`) and never renders the marketing landing page.

## Phase 5: Scalability (1M+ Users Readiness)
- **Background job queue**: `src/lib/job-queue.ts` (concurrency-limited worker pool, exponential backoff retries, dead-letter queue). For multi-node durable queues, swap the backing store for BullMQ/Redis or Upstash QStash.
- **Circuit breakers**: `src/lib/circuit-breaker.ts` (`CLOSED` / `OPEN` / `HALF_OPEN` with fallback).
- **Idempotency keys**: `src/lib/idempotency.ts` (distributed persistent store + payload hash validation).
- **Stateless horizontal scaling & load balancing**:
  - `Dockerfile` (multi-stage non-root production image)
  - `deploy/nginx.conf` (`least_conn` upstream pool, Brotli/Gzip, failover, immutable asset caching)
  - `deploy/docker-compose.scale.yml` (3 stateless app replicas + Redis + Nginx)
  - `deploy/k8s/hpa.yaml` (RollingUpdate, `/api/health` liveness, `/api/ready` readiness, HPA 2–20 replicas)

## Manual Infrastructure Checklist
1. Set `REDIS_REST_URL` and `REDIS_REST_TOKEN` in production to activate shared Redis caching.
2. Set `OTEL_EXPORTER_OTLP_ENDPOINT` (e.g., Jaeger, Grafana Tempo, Honeycomb) to export spans.
3. Configure GitHub Secrets (`NEXT_PUBLIC_APPWRITE_ENDPOINT`, `NEXT_PUBLIC_APPWRITE_PROJECT_ID`, `NEXT_PUBLIC_APPWRITE_DATABASE_ID`, `APPWRITE_API_KEY`) for daily backups.
4. Optionally install `@node-rs/argon2` if using `src/lib/password.ts` for custom non-Appwrite credentials.
5. Configure your cloud ingress/CDN (Vercel, Cloudflare, or Nginx) to terminate TLS and enforce HSTS + Brotli.

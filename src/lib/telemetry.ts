/**
 * Lightweight OpenTelemetry-Compatible Distributed Tracing (W3C Trace Context)
 *
 * Generates standard W3C `traceparent` headers, tracks nested span timings,
 * and exports finished spans via OTLP/HTTP JSON when `OTEL_EXPORTER_OTLP_ENDPOINT`
 * is configured on the server.
 */

import { CircuitBreaker } from './circuit-breaker'

export interface TraceContext {
  traceId: string
  spanId: string
  parentSpanId?: string
  traceFlags: string
}

export interface SpanRecord {
  traceId: string
  spanId: string
  parentSpanId?: string
  name: string
  startTimeMs: number
  endTimeMs: number
  durationMs: number
  status: 'OK' | 'ERROR'
  attributes: Record<string, string | number | boolean>
  errorMessage?: string
}

const TRACEPARENT_RE = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/i
const MAX_RECENT_SPANS = 200

// Fail fast when the OTLP collector is unreachable: after 5 consecutive
// failures the breaker opens for 60s instead of paying the 1.5s timeout
// on every span export.
const otlpExportBreaker = new CircuitBreaker({
  name: 'otlp-export',
  failureThreshold: 5,
  resetTimeoutMs: 60_000,
})

const recentSpans: SpanRecord[] = []

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength)
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < byteLength; i++) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export function createTraceContext(parent?: TraceContext): TraceContext {
  return {
    traceId: parent?.traceId || randomHex(16),
    spanId: randomHex(8),
    parentSpanId: parent?.spanId,
    traceFlags: parent?.traceFlags || '01',
  }
}

export function formatTraceparent(ctx: TraceContext): string {
  return `00-${ctx.traceId}-${ctx.spanId}-${ctx.traceFlags}`
}

export function extractTraceContext(headers: Headers | Record<string, string | undefined>): TraceContext | null {
  const raw = headers instanceof Headers
    ? headers.get('traceparent')
    : (headers.traceparent || headers.Traceparent)

  if (!raw) return null
  const match = TRACEPARENT_RE.exec(raw.trim())
  if (!match) return null

  return {
    traceId: match[1].toLowerCase(),
    spanId: match[2].toLowerCase(),
    traceFlags: match[3].toLowerCase(),
  }
}

export function createTraceHeaders(ctx: TraceContext): Record<string, string> {
  return {
    traceparent: formatTraceparent(ctx),
    'x-trace-id': ctx.traceId,
  }
}

async function exportSpanOtlp(span: SpanRecord): Promise<void> {
  if (typeof window !== 'undefined') return
  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT
  if (!endpoint) return

  const url = `${endpoint.replace(/\/+$/, '')}/v1/traces`
  const payload = {
    resourceSpans: [
      {
        resource: {
          attributes: [
            { key: 'service.name', value: { stringValue: process.env.OTEL_SERVICE_NAME || 'inventory-lite-saas' } },
          ],
        },
        scopeSpans: [
          {
            scope: { name: 'inventory-lite-tracer' },
            spans: [
              {
                traceId: span.traceId,
                spanId: span.spanId,
                parentSpanId: span.parentSpanId,
                name: span.name,
                startTimeUnixNano: String(Math.round(span.startTimeMs * 1_000_000)),
                endTimeUnixNano: String(Math.round(span.endTimeMs * 1_000_000)),
                status: { code: span.status === 'OK' ? 1 : 2, message: span.errorMessage },
                attributes: Object.entries(span.attributes).map(([key, val]) => ({
                  key,
                  value:
                    typeof val === 'number'
                      ? { doubleValue: val }
                      : typeof val === 'boolean'
                        ? { boolValue: val }
                        : { stringValue: val },
                })),
              },
            ],
          },
        ],
      },
    ],
  }

  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 1500)
    await otlpExportBreaker.execute(() =>
      fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      }).finally(() => clearTimeout(timer))
    )
  } catch {
    // Telemetry export must never break application requests
  }
}

/**
 * Execute an async operation inside a traced span.
 */
export async function withSpan<T>(
  name: string,
  fn: (ctx: TraceContext) => Promise<T>,
  options: {
    parent?: TraceContext | null
    attributes?: Record<string, string | number | boolean>
  } = {}
): Promise<T> {
  const ctx = createTraceContext(options.parent || undefined)
  const startTimeMs = Date.now()
  let status: 'OK' | 'ERROR' = 'OK'
  let errorMessage: string | undefined

  try {
    return await fn(ctx)
  } catch (err: any) {
    status = 'ERROR'
    errorMessage = err?.message || String(err)
    throw err
  } finally {
    const endTimeMs = Date.now()
    const span: SpanRecord = {
      traceId: ctx.traceId,
      spanId: ctx.spanId,
      parentSpanId: ctx.parentSpanId,
      name,
      startTimeMs,
      endTimeMs,
      durationMs: endTimeMs - startTimeMs,
      status,
      attributes: options.attributes || {},
      ...(errorMessage ? { errorMessage } : {}),
    }
    recentSpans.push(span)
    if (recentSpans.length > MAX_RECENT_SPANS) {
      recentSpans.shift()
    }
    void exportSpanOtlp(span)
  }
}

export function getRecentSpans(limit = 50): SpanRecord[] {
  return recentSpans.slice(-limit)
}

export function clearRecentSpans(): void {
  recentSpans.length = 0
}

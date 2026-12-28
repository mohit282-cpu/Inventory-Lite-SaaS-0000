/**
 * API Route Instrumentation Helper
 *
 * Wraps a route handler with:
 * - p50/p95/p99 latency recording (`latencyMetrics`, surfaced by /api/health?metrics=true);
 *   HTTP >=500 responses and thrown errors count as errors, 4xx do not
 * - an OTel-style span (exported when OTEL_EXPORTER_OTLP_ENDPOINT is set)
 * - an AsyncLocalStorage request context so logger entries inherit the inbound
 *   `x-request-id` (or a generated ID) as their correlationId
 * - an `x-request-id` response header for support/debugging
 */

import { latencyMetrics } from './metrics'
import { withSpan, extractTraceContext } from './telemetry'
import { runWithRequestId, generateRequestId } from './request-context'

const MAX_INBOUND_REQUEST_ID_LENGTH = 128

export async function instrumentRoute<T extends Response>(
  route: string,
  request: Request,
  handler: () => Promise<T>
): Promise<T> {
  const inboundId = request.headers.get('x-request-id')?.trim()
  const requestId =
    inboundId && inboundId.length <= MAX_INBOUND_REQUEST_ID_LENGTH
      ? inboundId
      : generateRequestId()

  const parentTrace = extractTraceContext(request.headers)
  const start = performance.now()
  let isError = false

  try {
    const response = await runWithRequestId(requestId, () =>
      withSpan(`http ${route}`, () => handler(), {
        parent: parentTrace,
        attributes: { 'http.route': route, 'request.id': requestId },
      })
    )

    if (response && typeof response.status === 'number' && response.status >= 500) {
      isError = true
    }

    try {
      response.headers.set('x-request-id', requestId)
    } catch {
      // Immutable response headers are non-fatal
    }

    return response
  } catch (err) {
    isError = true
    throw err
  } finally {
    latencyMetrics.record(route, performance.now() - start, isError)
  }
}

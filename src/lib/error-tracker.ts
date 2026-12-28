/**
 * Lightweight Error Tracking & Alerting Adapter
 *
 * Logs structured errors via `logger.error` with correlation IDs and forwards
 * sanitized alerts to `ERROR_TRACKING_WEBHOOK_URL` (e.g. Slack/Discord/Sentry
 * relay) when configured on the server.
 */

import { logger, type LogContext } from './logger'
import { CircuitBreaker } from './circuit-breaker'

// Fail fast when the alert relay is down: after 3 consecutive failures the
// breaker opens for 30s so error paths never queue up behind a dead webhook.
const alertWebhookBreaker = new CircuitBreaker({
  name: 'error-alert-webhook',
  failureThreshold: 3,
  resetTimeoutMs: 30_000,
})

export interface TrackedErrorReport {
  correlationId: string
  timestamp: string
  name: string
  message: string
  severity: 'ERROR' | 'CRITICAL'
  environment: string
  path?: string
  tags?: Record<string, string>
}

export async function captureException(
  error: unknown,
  context: LogContext & { tags?: Record<string, string>; severity?: 'ERROR' | 'CRITICAL' } = {}
): Promise<string> {
  const errObj = error instanceof Error ? error : new Error(String(error))
  const severity = context.severity || 'ERROR'
  const correlationId = logger.error(errObj.message, errObj, {
    ...context,
    severity,
  })

  if (typeof window === 'undefined') {
    const webhookUrl = process.env.ERROR_TRACKING_WEBHOOK_URL
    if (webhookUrl) {
      const report: TrackedErrorReport = {
        correlationId,
        timestamp: new Date().toISOString(),
        name: errObj.name,
        message: errObj.message.slice(0, 500),
        severity,
        environment: process.env.NODE_ENV || 'development',
        path: context.path,
        tags: context.tags,
      }

      try {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 2000)
        await alertWebhookBreaker.execute(() =>
          fetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(report),
            signal: controller.signal,
          }).finally(() => clearTimeout(timer))
        )
      } catch {
        // Error forwarding must never crash the request handler
      }
    }
  }

  return correlationId
}

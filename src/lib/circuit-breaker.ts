/**
 * Circuit Breaker Pattern
 *
 * Isolates failing downstream services so a single outage doesn't cascade
 * across the entire application.
 *
 * States:
 * - CLOSED: Normal operation; failures increment counter.
 * - OPEN: Fails fast without calling the upstream until `resetTimeoutMs` elapses.
 * - HALF_OPEN: Allows one probe request; success closes, failure re-opens.
 */

export type CircuitState = 'CLOSED' | 'OPEN' | 'HALF_OPEN'

export interface CircuitBreakerOptions {
  name?: string
  failureThreshold?: number
  resetTimeoutMs?: number
  successThreshold?: number
}

export class CircuitBreakerOpenError extends Error {
  constructor(name: string, retryAfterMs: number) {
    super(`Circuit breaker '${name}' is OPEN. Retry after ${Math.ceil(retryAfterMs / 1000)}s.`)
    this.name = 'CircuitBreakerOpenError'
  }
}

export class CircuitBreaker {
  readonly name: string
  private state: CircuitState = 'CLOSED'
  private failureCount = 0
  private successCount = 0
  private openedAt = 0
  private readonly failureThreshold: number
  private readonly resetTimeoutMs: number
  private readonly successThreshold: number

  constructor(options: CircuitBreakerOptions = {}) {
    this.name = options.name || 'default'
    this.failureThreshold = options.failureThreshold ?? 5
    this.resetTimeoutMs = options.resetTimeoutMs ?? 30_000
    this.successThreshold = options.successThreshold ?? 2
  }

  getState(): CircuitState {
    if (this.state === 'OPEN' && Date.now() - this.openedAt >= this.resetTimeoutMs) {
      this.state = 'HALF_OPEN'
      this.successCount = 0
    }
    return this.state
  }

  getStats() {
    return {
      name: this.name,
      state: this.getState(),
      failureCount: this.failureCount,
      successCount: this.successCount,
      failureThreshold: this.failureThreshold,
      resetTimeoutMs: this.resetTimeoutMs,
    }
  }

  async execute<T>(fn: () => Promise<T>, fallback?: (err: unknown) => Promise<T> | T): Promise<T> {
    const currentState = this.getState()
    if (currentState === 'OPEN') {
      const remaining = Math.max(0, this.resetTimeoutMs - (Date.now() - this.openedAt))
      const openErr = new CircuitBreakerOpenError(this.name, remaining)
      if (fallback) return await fallback(openErr)
      throw openErr
    }

    try {
      const result = await fn()
      this.onSuccess()
      return result
    } catch (err) {
      this.onFailure()
      if (fallback) return await fallback(err)
      throw err
    }
  }

  private onSuccess(): void {
    if (this.state === 'HALF_OPEN') {
      this.successCount++
      if (this.successCount >= this.successThreshold) {
        this.reset()
      }
    } else {
      this.failureCount = 0
    }
  }

  private onFailure(): void {
    this.failureCount++
    if (this.state === 'HALF_OPEN' || this.failureCount >= this.failureThreshold) {
      this.state = 'OPEN'
      this.openedAt = Date.now()
      this.successCount = 0
    }
  }

  reset(): void {
    this.state = 'CLOSED'
    this.failureCount = 0
    this.successCount = 0
    this.openedAt = 0
  }
}

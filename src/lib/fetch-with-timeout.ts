/**
 * Timeout-Safe HTTP Fetch Wrapper
 *
 * Guarantees external API requests abort cleanly after `timeoutMs`
 * so hung upstream dependencies never stall workers or user requests.
 */

import { TimeoutError } from './async-utils'

export const DEFAULT_API_TIMEOUT_MS = 10_000

export interface FetchWithTimeoutOptions extends RequestInit {
  timeoutMs?: number
}

export async function fetchWithTimeout(
  url: string | URL,
  options: FetchWithTimeoutOptions = {}
): Promise<Response> {
  const { timeoutMs = DEFAULT_API_TIMEOUT_MS, signal: externalSignal, ...init } = options
  const controller = new AbortController()

  const onExternalAbort = () => controller.abort()
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort()
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true })
    }
  }

  const timer = setTimeout(() => {
    controller.abort()
  }, timeoutMs)

  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    })
  } catch (err: any) {
    if (err?.name === 'AbortError' && !externalSignal?.aborted) {
      throw new TimeoutError(`Request to ${String(url)} timed out after ${timeoutMs}ms`)
    }
    throw err
  } finally {
    clearTimeout(timer)
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort)
    }
  }
}

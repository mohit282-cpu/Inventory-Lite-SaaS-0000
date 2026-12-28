/**
 * Request Context (AsyncLocalStorage)
 *
 * Propagates a per-request ID through the async call stack so every logger
 * entry inside one request shares the same correlationId — without threading
 * it manually through every function signature.
 *
 * Client-safe by construction: the AsyncLocalStorage binding is resolved via
 * eval('require') at runtime, so browser bundles never import `async_hooks`
 * (falls back to null → logger generates its own IDs, as before).
 */

interface RequestStore {
  requestId: string
}

interface AsyncLocalStorageLike {
  run<T>(store: RequestStore, fn: () => T): T
  getStore(): RequestStore | undefined
}

let cachedAls: AsyncLocalStorageLike | null | undefined

function getAsyncLocalStorage(): AsyncLocalStorageLike | null {
  if (cachedAls !== undefined) return cachedAls
  let instance: AsyncLocalStorageLike | null = null
  try {
    // Dynamic, non-analyzable require so client bundles stay clean
    const req = eval('require') as NodeRequire
    const mod = req('async_hooks')
    instance = mod && mod.AsyncLocalStorage ? new mod.AsyncLocalStorage() : null
  } catch {
    instance = null
  }
  cachedAls = instance
  return instance
}

/** Generate a compact request correlation ID. */
export function generateRequestId(): string {
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
}

/**
 * Run `fn` with `requestId` as the ambient request context.
 * Without AsyncLocalStorage support (browser/edge) it simply runs `fn`.
 */
export function runWithRequestId<T>(requestId: string, fn: () => Promise<T>): Promise<T> {
  const als = getAsyncLocalStorage()
  if (!als) return fn()
  return als.run({ requestId }, fn)
}

/** Current request's ID, or undefined outside a request context. */
export function currentRequestId(): string | undefined {
  return getAsyncLocalStorage()?.getStore()?.requestId
}

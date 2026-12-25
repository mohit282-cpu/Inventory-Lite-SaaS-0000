/**
 * N+1 Query Elimination: Microtask Batch Loader & Chunked ID Fetcher
 *
 * Coalesces multiple individual record lookups occurring within the same
 * tick into a single batched database call, and chunks large ID lists so
 * Appwrite/SQL `IN` queries never exceed parameter limits.
 */

export type BatchLoadFn<K, V> = (keys: readonly K[]) => Promise<(V | null | undefined)[]>

export class BatchLoader<K, V> {
  private queue: Array<{
    key: K
    resolve: (value: V | null) => void
    reject: (reason?: unknown) => void
  }> = []
  private cache = new Map<K, Promise<V | null>>()
  private scheduled = false
  private readonly batchFn: BatchLoadFn<K, V>
  private readonly maxBatchSize: number

  constructor(batchFn: BatchLoadFn<K, V>, options: { maxBatchSize?: number } = {}) {
    this.batchFn = batchFn
    this.maxBatchSize = options.maxBatchSize ?? 100
  }

  load(key: K): Promise<V | null> {
    const existing = this.cache.get(key)
    if (existing) {
      return existing
    }

    const promise = new Promise<V | null>((resolve, reject) => {
      this.queue.push({ key, resolve, reject })
      if (!this.scheduled) {
        this.scheduled = true
        queueMicrotask(() => {
          void this.dispatch()
        })
      }
    })

    this.cache.set(key, promise)
    return promise
  }

  async loadMany(keys: readonly K[]): Promise<(V | null)[]> {
    return Promise.all(keys.map((key) => this.load(key)))
  }

  clear(): void {
    this.cache.clear()
  }

  private async dispatch(): Promise<void> {
    const currentQueue = this.queue
    this.queue = []
    this.scheduled = false

    for (let i = 0; i < currentQueue.length; i += this.maxBatchSize) {
      const chunk = currentQueue.slice(i, i + this.maxBatchSize)
      const keys = chunk.map((entry) => entry.key)
      try {
        const results = await this.batchFn(keys)
        if (results.length !== chunk.length) {
          throw new Error(
            `BatchLoader mismatch: expected ${chunk.length} results, received ${results.length}`
          )
        }
        chunk.forEach((entry, index) => {
          const val = results[index]
          entry.resolve(val === undefined ? null : val)
        })
      } catch (err) {
        chunk.forEach((entry) => entry.reject(err))
      }
    }
  }
}

/**
 * Fetch records by a list of IDs in chunked bulk queries and return a lookup Map.
 * Replaces N+1 `for (const id of ids) await getById(id)` loops with O(ids / chunkSize) queries.
 */
export async function batchFetchByIds<T>(
  ids: readonly string[],
  fetcher: (chunk: string[]) => Promise<T[]>,
  getId: (item: T) => string,
  chunkSize = 100
): Promise<Map<string, T>> {
  const uniqueIds = Array.from(new Set(ids.filter(Boolean)))
  const map = new Map<string, T>()

  if (uniqueIds.length === 0) {
    return map
  }

  const chunks: string[][] = []
  for (let i = 0; i < uniqueIds.length; i += chunkSize) {
    chunks.push(uniqueIds.slice(i, i + chunkSize))
  }

  const pages = await Promise.all(chunks.map((chunk) => fetcher(chunk)))
  for (const items of pages) {
    for (const item of items) {
      map.set(getId(item), item)
    }
  }

  return map
}

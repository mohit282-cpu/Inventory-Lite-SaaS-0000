/**
 * Bounded Connection / Concurrency Pool
 *
 * Limits simultaneous outbound DB/HTTP operations so traffic spikes reuse a
 * small, predictable pool of connections instead of opening hundreds of sockets.
 */

export class ConnectionPool {
  private active = 0
  private queue: Array<() => void> = []
  readonly maxConcurrent: number

  constructor(maxConcurrent = 10) {
    this.maxConcurrent = Math.max(1, Math.floor(maxConcurrent))
  }

  getStats() {
    return {
      active: this.active,
      queued: this.queue.length,
      maxConcurrent: this.maxConcurrent,
    }
  }

  private async acquire(): Promise<void> {
    if (this.active < this.maxConcurrent) {
      this.active++
      return
    }
    await new Promise<void>((resolve) => {
      this.queue.push(() => {
        this.active++
        resolve()
      })
    })
  }

  private release(): void {
    this.active = Math.max(0, this.active - 1)
    const next = this.queue.shift()
    if (next) next()
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    await this.acquire()
    try {
      return await task()
    } finally {
      this.release()
    }
  }
}

export const dbConnectionPool = new ConnectionPool(10)

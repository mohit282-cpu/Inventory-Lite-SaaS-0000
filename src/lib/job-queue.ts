/**
 * Background Job Queue Abstraction
 *
 * Moves heavy work (PDF/Excel exports, bulk emails, report generation, webhooks)
 * off the HTTP request path so users receive an instant response.
 * Supports retries with exponential backoff and dead-letter tracking.
 */

export type JobStatus = 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'DEAD_LETTER'

export interface JobRecord<TPayload = unknown, TResult = unknown> {
  id: string
  type: string
  payload: TPayload
  status: JobStatus
  attempts: number
  maxAttempts: number
  createdAt: string
  updatedAt: string
  result?: TResult
  error?: string
}

export type JobHandler<TPayload = any, TResult = any> = (
  payload: TPayload,
  job: JobRecord<TPayload, TResult>
) => Promise<TResult>

export interface EnqueueOptions {
  maxAttempts?: number
  backoffBaseMs?: number
}

export class JobQueue {
  private handlers = new Map<string, JobHandler>()
  private jobs = new Map<string, JobRecord>()
  private queue: Array<{ id: string; backoffBaseMs: number }> = []
  private deadLetterQueue: JobRecord[] = []
  private activeWorkers = 0
  private readonly concurrency: number

  constructor(options: { concurrency?: number } = {}) {
    this.concurrency = Math.max(1, options.concurrency ?? 4)
  }

  register<TPayload, TResult>(type: string, handler: JobHandler<TPayload, TResult>): void {
    this.handlers.set(type, handler as JobHandler)
  }

  enqueue<TPayload = unknown, TResult = unknown>(
    type: string,
    payload: TPayload,
    options: EnqueueOptions = {}
  ): JobRecord<TPayload, TResult> {
    if (!this.handlers.has(type)) {
      throw new Error(`No handler registered for job type '${type}'`)
    }

    const id = `job_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
    const now = new Date().toISOString()
    const record: JobRecord<TPayload, TResult> = {
      id,
      type,
      payload,
      status: 'QUEUED',
      attempts: 0,
      maxAttempts: options.maxAttempts ?? 3,
      createdAt: now,
      updatedAt: now,
    }

    this.jobs.set(id, record as JobRecord)
    this.queue.push({ id, backoffBaseMs: options.backoffBaseMs ?? 100 })
    void this.pump()
    return record
  }

  getJob<TPayload = unknown, TResult = unknown>(id: string): JobRecord<TPayload, TResult> | null {
    return (this.jobs.get(id) as JobRecord<TPayload, TResult> | undefined) ?? null
  }

  getDeadLetters(): JobRecord[] {
    return [...this.deadLetterQueue]
  }

  getStats() {
    return {
      queued: this.queue.length,
      activeWorkers: this.activeWorkers,
      totalJobs: this.jobs.size,
      deadLetters: this.deadLetterQueue.length,
    }
  }

  private async pump(): Promise<void> {
    while (this.activeWorkers < this.concurrency && this.queue.length > 0) {
      const next = this.queue.shift()
      if (!next) return
      const job = this.jobs.get(next.id)
      if (!job) continue

      this.activeWorkers++
      void this.processJob(job, next.backoffBaseMs).finally(() => {
        this.activeWorkers--
        void this.pump()
      })
    }
  }

  private async processJob(job: JobRecord, backoffBaseMs: number): Promise<void> {
    const handler = this.handlers.get(job.type)
    if (!handler) {
      job.status = 'DEAD_LETTER'
      job.error = `Handler missing for job type '${job.type}'`
      job.updatedAt = new Date().toISOString()
      this.deadLetterQueue.push({ ...job })
      return
    }

    job.status = 'PROCESSING'
    job.attempts++
    job.updatedAt = new Date().toISOString()

    try {
      job.result = await handler(job.payload, job)
      job.status = 'COMPLETED'
      job.error = undefined
      job.updatedAt = new Date().toISOString()
    } catch (err: any) {
      job.error = err?.message || String(err)
      job.updatedAt = new Date().toISOString()

      if (job.attempts < job.maxAttempts) {
        job.status = 'QUEUED'
        const delayMs = backoffBaseMs * Math.pow(2, job.attempts - 1)
        await new Promise((resolve) => setTimeout(resolve, delayMs))
        this.queue.push({ id: job.id, backoffBaseMs })
      } else {
        job.status = 'DEAD_LETTER'
        this.deadLetterQueue.push({ ...job })
      }
    }
  }

  clear(): void {
    this.jobs.clear()
    this.queue = []
    this.deadLetterQueue = []
  }
}

export const jobQueue = new JobQueue()

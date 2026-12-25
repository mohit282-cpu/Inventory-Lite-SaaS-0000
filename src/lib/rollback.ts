/**
 * Automatic Rollback (Saga Compensation) Runner
 *
 * Tracks completed mutating steps in a multi-step workflow and automatically
 * executes registered compensating rollback handlers in reverse (LIFO) order
 * whenever any step throws.
 */

import { operationalLogger } from './observability'

export interface RollbackStep {
  name: string
  compensate: () => Promise<void> | void
}

export interface RollbackResult {
  rolledBack: string[]
  failedRollbacks: Array<{ name: string; error: string }>
}

export class RollbackManager {
  private steps: RollbackStep[] = []
  private readonly businessId: string
  private readonly operationId: string

  constructor(businessId = 'system', operationId = `op_${Date.now()}`) {
    this.businessId = businessId
    this.operationId = operationId
  }

  /**
   * Register a compensating action to execute if a subsequent step fails.
   */
  register(name: string, compensate: () => Promise<void> | void): void {
    this.steps.push({ name, compensate })
  }

  /**
   * Execute all registered rollbacks in reverse (LIFO) order.
   */
  async rollbackAll(cause?: unknown): Promise<RollbackResult> {
    const rolledBack: string[] = []
    const failedRollbacks: Array<{ name: string; error: string }> = []

    while (this.steps.length > 0) {
      const step = this.steps.pop()!
      try {
        await step.compensate()
        rolledBack.push(step.name)
      } catch (rollbackErr: any) {
        const message = rollbackErr?.message || String(rollbackErr)
        failedRollbacks.push({ name: step.name, error: message })
        operationalLogger.logEvent({
          eventName: 'ROLLBACK_FAILURE',
          severity: 'CRITICAL',
          businessId: this.businessId,
          operationId: this.operationId,
          message: `Automatic rollback failed for step '${step.name}': ${message}`,
          metadata: {
            stepName: step.name,
            originalError: cause instanceof Error ? cause.message : String(cause || ''),
          },
        })
      }
    }

    return { rolledBack, failedRollbacks }
  }
}

/**
 * Run a multi-step operation with automatic LIFO rollback on any thrown error.
 */
export async function withRollback<T>(
  operation: (tx: RollbackManager) => Promise<T>,
  context: { businessId?: string; operationId?: string } = {}
): Promise<T> {
  const tx = new RollbackManager(context.businessId, context.operationId)
  try {
    return await operation(tx)
  } catch (err) {
    await tx.rollbackAll(err)
    throw err
  }
}

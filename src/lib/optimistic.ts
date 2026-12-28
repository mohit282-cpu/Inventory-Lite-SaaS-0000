/**
 * Optimistic Update Helper
 *
 * Applies a UI change immediately ("apply"), runs the server mutation, and
 * rolls the UI back if the mutation fails — so lists update at local speed
 * instead of waiting for the network round-trip, without ever leaving the
 * screen out of sync with the server on error.
 *
 * Usage:
 *   await runOptimistic({
 *     apply: () => {
 *       const snapshot = items
 *       setItems(items.filter((i) => i.$id !== id))
 *       return () => setItems(snapshot)   // rollback
 *     },
 *     mutate: () => service.deleteItem(id),
 *   })
 */

export interface OptimisticPlan<T> {
  /** Apply the change to local state immediately. Returns a rollback function. */
  apply: () => () => void
  /** The server-side mutation to run after the UI has updated. */
  mutate: () => Promise<T>
}

/**
 * Run `mutate` after applying an optimistic UI change.
 * On failure: restores the previous state via the rollback function, then
 * rethrows the original error (rollback errors are swallowed so they can
 * never mask the real cause).
 */
export async function runOptimistic<T>(plan: OptimisticPlan<T>): Promise<T> {
  const rollback = plan.apply()
  try {
    return await plan.mutate()
  } catch (err) {
    try {
      rollback()
    } catch {
      // Rollback must never mask the original mutation error
    }
    throw err
  }
}

let tempCounter = 0

/**
 * Generate a unique temporary ID for optimistic list inserts.
 * Not a real server ID — it disappears on the next authoritative refetch.
 */
export function makeTempId(prefix = 'tmp'): string {
  tempCounter = (tempCounter + 1) % 1_000_000
  return `${prefix}_${Date.now().toString(36)}_${tempCounter}`
}

"use client"

import { useCallback, useEffect, useRef, useState } from 'react'

export interface UndoActionOptions {
  delayMs?: number
  onCommit: () => Promise<void> | void
  onUndo?: () => void
  onError?: (error: unknown) => void
}

/**
 * Deferred Undo Hook for Accidental Deletes / Destructive Actions
 *
 * Schedules a destructive mutation after `delayMs` (default 5s) so users
 * can click "Undo" to cancel cleanly before data is permanently removed.
 */
export function useUndoAction(defaultDelayMs = 5000) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingRef = useRef<UndoActionOptions | null>(null)
  const [hasPendingUndo, setHasPendingUndo] = useState(false)

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const undo = useCallback(() => {
    if (!pendingRef.current) return
    clearTimer()
    const action = pendingRef.current
    pendingRef.current = null
    setHasPendingUndo(false)
    action.onUndo?.()
  }, [clearTimer])

  const schedule = useCallback(
    (options: UndoActionOptions) => {
      // Flush any previous pending action before scheduling a new one
      if (pendingRef.current) {
        clearTimer()
        const prev = pendingRef.current
        pendingRef.current = null
        void Promise.resolve(prev.onCommit()).catch((err) => prev.onError?.(err))
      }

      pendingRef.current = options
      setHasPendingUndo(true)

      timerRef.current = setTimeout(() => {
        const current = pendingRef.current
        pendingRef.current = null
        timerRef.current = null
        setHasPendingUndo(false)
        if (current) {
          void Promise.resolve(current.onCommit()).catch((err) => current.onError?.(err))
        }
      }, options.delayMs ?? defaultDelayMs)
    },
    [clearTimer, defaultDelayMs]
  )

  useEffect(() => {
    return () => {
      clearTimer()
    }
  }, [clearTimer])

  return {
    hasPendingUndo,
    schedule,
    undo,
  }
}

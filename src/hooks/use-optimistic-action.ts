"use client"

import { useState, useCallback, useRef, useEffect } from 'react'

export interface OptimisticActionOptions<T> {
  onError?: (error: unknown, previousValue: T) => void
  onSuccess?: (result: T) => void
}

/**
 * Optimistic UI State Hook
 *
 * Updates the UI immediately before the server responds, and automatically
 * rolls back to the previous state if the async mutation fails.
 */
export function useOptimisticAction<T>(initialValue: T) {
  const [value, setValue] = useState<T>(initialValue)
  const [isPending, setIsPending] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const valueRef = useRef<T>(initialValue)

  useEffect(() => {
    valueRef.current = value
  }, [value])

  const execute = useCallback(
    async (
      optimisticValue: T,
      asyncAction: () => Promise<T | void>,
      options: OptimisticActionOptions<T> = {}
    ) => {
      const previous = valueRef.current
      setError(null)
      setValue(optimisticValue)
      setIsPending(true)

      try {
        const result = await asyncAction()
        const finalValue = result === undefined ? optimisticValue : result
        setValue(finalValue)
        options.onSuccess?.(finalValue)
        return finalValue
      } catch (err) {
        setValue(previous)
        setError(err)
        options.onError?.(err, previous)
        throw err
      } finally {
        setIsPending(false)
      }
    },
    []
  )

  return {
    value,
    setValue,
    isPending,
    error,
    execute,
  }
}

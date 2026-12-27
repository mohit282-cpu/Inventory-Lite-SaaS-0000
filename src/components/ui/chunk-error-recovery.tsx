'use client'

import { useEffect } from 'react'
import { logger } from '@/lib/logger'

const CHUNK_RELOAD_KEY = 'inventory_lite_chunk_reload_ts'
const RELOAD_COOLDOWN_MS = 15000 // 15s cooldown to prevent infinite reload loops

function isChunkError(err: unknown): boolean {
  if (!err) return false
  const message =
    typeof err === 'string'
      ? err
      : (err as { message?: string; name?: string })?.message ||
        (err as { name?: string })?.name ||
        String(err)
  const lower = message.toLowerCase()
  return (
    lower.includes('chunkloaderror') ||
    lower.includes('loading chunk') ||
    lower.includes('loading css chunk') ||
    lower.includes('failed to load script') ||
    lower.includes('failed to fetch dynamically imported module') ||
    lower.includes('importing a module script failed') ||
    lower.includes('error loading dynamically imported module')
  )
}

async function clearCachesAndReload(): Promise<void> {
  try {
    if ('caches' in window) {
      const names = await window.caches.keys()
      await Promise.all(names.map((name) => window.caches.delete(name)))
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations()
      await Promise.all(regs.map((reg) => reg.unregister()))
    }
  } catch {
    // Proceed with reload even if cache/SW cleanup fails
  }
  window.location.reload()
}

export function ChunkErrorRecovery() {
  useEffect(() => {
    if (typeof window === 'undefined') return

    function handleChunkFailure(error: unknown) {
      if (!isChunkError(error)) return

      const correlationId = logger.error('Chunk loading failure detected', error, {
        category: 'CHUNK_LOAD',
      })

      try {
        const lastReload = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0')
        const now = Date.now()

        if (now - lastReload > RELOAD_COOLDOWN_MS) {
          sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now))
          logger.warn('Clearing SW caches and reloading for chunk recovery', { correlationId })
          void clearCachesAndReload()
        } else {
          logger.warn('Chunk reload suppressed due to recent reload cooldown', { correlationId })
        }
      } catch {
        // Ignore storage errors in restricted webviews
      }
    }

    const handleError = (event: ErrorEvent) => {
      if (isChunkError(event.error) || isChunkError(event.message)) {
        handleChunkFailure(event.error || event.message)
      }
    }

    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      if (isChunkError(event.reason)) {
        handleChunkFailure(event.reason)
      }
    }

    window.addEventListener('error', handleError, true)
    window.addEventListener('unhandledrejection', handleUnhandledRejection, true)

    return () => {
      window.removeEventListener('error', handleError, true)
      window.removeEventListener('unhandledrejection', handleUnhandledRejection, true)
    }
  }, [])

  return null
}

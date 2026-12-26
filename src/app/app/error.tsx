'use client'

import { useEffect, useState } from 'react'
import { logger } from '@/lib/logger'
import { AlertTriangle, RefreshCw, LayoutDashboard } from 'lucide-react'
import { Button } from '@/components/ui/button'
import Link from 'next/link'

const PWA_RELOAD_KEY = 'inventory_lite_pwa_error_reload_ts'
const RELOAD_COOLDOWN_MS = 12_000

function isChunkOrNetworkError(err?: Error | null): boolean {
  if (!err) return false
  const text = `${err.name || ''} ${err.message || ''}`
  return (
    text.includes('ChunkLoadError') ||
    text.includes('Loading chunk') ||
    text.includes('Failed to fetch dynamically imported module') ||
    text.includes('failed to load script') ||
    text.includes('Failed to fetch') ||
    text.includes('NetworkError') ||
    text.includes('Load failed')
  )
}

async function clearPwaCachesAndReload(): Promise<void> {
  try {
    if (typeof window !== 'undefined' && 'caches' in window) {
      const keys = await caches.keys()
      await Promise.all(keys.map((key) => caches.delete(key)))
    }
  } catch {
    // Non-fatal; continue to reload
  }
  window.location.reload()
}

function getModuleTitle(pathname: string): string {
  if (!pathname) return 'Unable to load page'
  if (pathname.includes('/sales/new')) return 'Unable to load Sales Terminal'
  if (pathname.includes('/sales')) return 'Unable to load Sales Module'
  if (pathname.includes('/products')) return 'Unable to load Products Module'
  if (pathname.includes('/customers')) return 'Unable to load Customers Module'
  if (pathname.includes('/purchases')) return 'Unable to load Purchases Module'
  if (pathname.includes('/suppliers')) return 'Unable to load Suppliers Module'
  if (pathname.includes('/credit')) return 'Unable to load Credit / Udhar Module'
  if (pathname.includes('/expenses')) return 'Unable to load Expenses Module'
  if (pathname.includes('/stock')) return 'Unable to load Inventory Stock Module'
  if (pathname.includes('/audit')) return 'Unable to load Audit & Compliance Module'
  if (pathname.includes('/settings')) return 'Unable to load Settings Module'
  return 'Unable to load page'
}

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  const [correlationId, setCorrelationId] = useState<string>('')
  const [currentPath, setCurrentPath] = useState<string>('')
  const [isRecoverableReload, setIsRecoverableReload] = useState(false)

  useEffect(() => {
    const path = typeof window !== 'undefined' ? window.location.pathname : ''
    setCurrentPath(path)

    const chunkOrNet = isChunkOrNetworkError(error)
    setIsRecoverableReload(chunkOrNet)

    const id = logger.error('Application view error boundary caught error', error, {
      category: chunkOrNet ? 'CHUNK_LOAD' : 'RUNTIME',
      digest: error.digest,
      path,
    })
    setCorrelationId(id)

    // Auto-recover once from stale PWA chunk mismatches after a new deployment
    if (chunkOrNet && typeof window !== 'undefined') {
      const lastReload = Number(sessionStorage.getItem(PWA_RELOAD_KEY) || '0')
      const now = Date.now()
      if (now - lastReload > RELOAD_COOLDOWN_MS) {
        sessionStorage.setItem(PWA_RELOAD_KEY, String(now))
        void clearPwaCachesAndReload()
      }
    }
  }, [error])

  const moduleTitle = getModuleTitle(currentPath)

  const handleRetry = () => {
    if (isRecoverableReload) {
      void clearPwaCachesAndReload()
    } else {
      reset()
    }
  }

  return (
    <div className="p-6 sm:p-8 bg-white border border-slate-200 rounded-lg shadow-[0_1px_2px_rgba(15,23,42,0.04)] max-w-md mx-auto text-center space-y-4 my-8">
      <div className="h-11 w-11 bg-amber-50 border border-amber-200 rounded-full flex items-center justify-center mx-auto text-amber-700">
        <AlertTriangle className="h-5 w-5" />
      </div>

      <div className="space-y-1.5">
        <h2 className="text-base font-semibold text-slate-900">
          {moduleTitle}
        </h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          {isRecoverableReload
            ? 'A new app update or slow connection interrupted loading. Tap Retry Page to refresh cleanly.'
            : 'An unexpected error occurred while loading this section. Tap Retry Page to reload or return to the dashboard.'}
        </p>
      </div>

      {correlationId && (
        <div className="space-y-2">
          <div className="text-xs font-mono text-slate-600 bg-slate-50 px-2.5 py-1.5 rounded-md border border-slate-200/80 inline-block">
            Error Ref: {correlationId}
          </div>
          {error?.message && (
            <details className="text-left max-w-full">
              <summary className="text-xs text-slate-600 hover:text-slate-900 cursor-pointer text-center font-medium">
                Technical details
              </summary>
              <div className="mt-1.5 text-[11px] font-mono text-slate-700 bg-slate-50 border border-slate-200 rounded-md p-2.5 break-words">
                {error.name ? `${error.name}: ` : ''}
                {error.message.slice(0, 240)}
              </div>
            </details>
          )}
        </div>
      )}

      <div className="flex flex-col sm:flex-row justify-center gap-2.5 pt-2">
        <Button onClick={handleRetry} className="gap-2">
          <RefreshCw className="h-4 w-4" /> Retry Page
        </Button>
        <Button variant="outline" asChild>
          <Link href="/app/dashboard">
            <LayoutDashboard className="h-4 w-4 mr-1.5" /> Dashboard
          </Link>
        </Button>
      </div>
    </div>
  )
}

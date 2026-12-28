'use client'

import { useEffect, useState } from 'react'

const RECOVERY_KEY = 'inventory_lite_global_err_reload_ts'
const RELOAD_COOLDOWN_MS = 15000

function isChunkOrStaleAssetError(error: Error | null | undefined): boolean {
  if (!error) return false
  const text = `${error.name || ''} ${error.message || ''}`.toLowerCase()
  return (
    text.includes('chunkloaderror') ||
    text.includes('loading chunk') ||
    text.includes('loading css chunk') ||
    text.includes('failed to fetch dynamically imported module') ||
    text.includes('importing a module script failed') ||
    text.includes('error loading dynamically imported module') ||
    text.includes('failed to load script') ||
    text.includes('cannot find module')
  )
}

async function clearCachesAndReload(targetUrl?: string): Promise<void> {
  try {
    if (typeof window !== 'undefined' && 'caches' in window) {
      const names = await window.caches.keys()
      await Promise.all(names.map((name) => window.caches.delete(name)))
    }
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations()
      await Promise.all(regs.map((reg) => reg.unregister()))
    }
  } catch {
    // Proceed with reload even if cache/SW cleanup fails
  }
  if (targetUrl) {
    window.location.replace(targetUrl)
  } else {
    window.location.reload()
  }
}

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  const [correlationId, setCorrelationId] = useState<string>('')
  const [isRecovering, setIsRecovering] = useState<boolean>(false)

  const isStaleAsset = isChunkOrStaleAssetError(error)

  useEffect(() => {
    const id = `err_${Math.random().toString(36).substring(2, 10)}`
    setCorrelationId(id)
    console.error('[Global App Boundary Error]:', error, { digest: error.digest, id })

    // Automatically recover once from stale PWA / deployment chunk errors
    if (isStaleAsset && typeof window !== 'undefined') {
      try {
        const lastReload = Number(window.sessionStorage.getItem(RECOVERY_KEY) || '0')
        if (Date.now() - lastReload > RELOAD_COOLDOWN_MS) {
          window.sessionStorage.setItem(RECOVERY_KEY, String(Date.now()))
          setIsRecovering(true)
          void clearCachesAndReload()
        }
      } catch {
        // Ignore sessionStorage errors in restricted mobile webviews
      }
    }
  }, [error, isStaleAsset])

  const handleReload = () => {
    setIsRecovering(true)
    void clearCachesAndReload()
  }

  const handleGoToDashboard = () => {
    setIsRecovering(true)
    void clearCachesAndReload('/app/dashboard')
  }

  const errorDetails = `${error?.name || 'Error'}: ${error?.message || 'Unknown error'}${
    error?.digest ? `\nDigest: ${error.digest}` : ''
  }`

  return (
    <html lang="en">
      <body style={{ margin: 0, padding: 0, fontFamily: 'system-ui, -apple-system, sans-serif', backgroundColor: '#faf6ee', color: '#1f1b16' }}>
        <div style={{ display: 'flex', minHeight: '100vh', alignItems: 'center', justifyContent: 'center', padding: '1.5rem' }}>
          <div style={{ maxWidth: '28rem', width: '100%', backgroundColor: '#ffffff', border: '1px solid #e9e4da', borderRadius: '0.75rem', padding: '2rem', boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.08)', textAlign: 'center' }}>
            <div style={{ width: '3rem', height: '3rem', backgroundColor: isStaleAsset ? '#ffe9dc' : '#fef2f2', border: `1px solid ${isStaleAsset ? '#ffd1bb' : '#fecaca'}`, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1rem auto' }}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={isStaleAsset ? '#9a3412' : '#dc2626'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
                <line x1="12" y1="9" x2="12" y2="13" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
            </div>

            <h1 style={{ fontSize: '1.25rem', fontWeight: 800, color: '#1f1b16', marginBottom: '0.5rem', letterSpacing: '-0.025em' }}>
              {isRecovering
                ? 'Updating app...'
                : isStaleAsset
                  ? 'New update available'
                  : 'Something went wrong'}
            </h1>
            <p style={{ fontSize: '0.875rem', color: '#5e574b', marginBottom: '1.25rem', lineHeight: 1.5 }}>
              {isRecovering
                ? 'Clearing old cached files and loading the latest version.'
                : isStaleAsset
                  ? 'A newer version of Inventory Lite is ready. Tap Reload App to refresh cached files.'
                  : 'An unexpected error occurred while loading this view. Your data is safe â€” try reloading to refresh cached files.'}
            </p>

            {correlationId && (
              <div style={{ fontSize: '0.75rem', fontFamily: 'monospace', color: '#7a7164', backgroundColor: '#f4f1ea', padding: '0.5rem 0.75rem', borderRadius: '0.375rem', marginBottom: '1.25rem', display: 'inline-block' }}>
                Ref ID: {correlationId}
              </div>
            )}

            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                disabled={isRecovering}
                onClick={handleReload}
                style={{ backgroundColor: '#9a3412', color: '#ffffff', border: 'none', borderRadius: '0.5rem', padding: '0.625rem 1.25rem', fontSize: '0.875rem', fontWeight: 700, cursor: 'pointer', opacity: isRecovering ? 0.7 : 1 }}
              >
                {isRecovering ? 'Reloading...' : 'Reload App'}
              </button>
              <button
                type="button"
                disabled={isRecovering}
                onClick={handleGoToDashboard}
                style={{ backgroundColor: '#ffffff', color: '#1f1b16', border: '1px solid #d7d0c2', borderRadius: '0.5rem', padding: '0.625rem 1.25rem', fontSize: '0.875rem', fontWeight: 600, cursor: 'pointer', opacity: isRecovering ? 0.7 : 1 }}
              >
                Go to Dashboard
              </button>
            </div>

            {!isStaleAsset && (
              <button
                type="button"
                onClick={() => reset()}
                style={{ marginTop: '0.75rem', background: 'none', border: 'none', color: '#7a7164', fontSize: '0.75rem', textDecoration: 'underline', cursor: 'pointer' }}
              >
                Try rendering again without reload
              </button>
            )}

            <details style={{ marginTop: '1.25rem', textAlign: 'left', fontSize: '0.75rem', color: '#5e574b' }}>
              <summary style={{ cursor: 'pointer', fontWeight: 600, color: '#7a7164', textAlign: 'center' }}>
                Technical details
              </summary>
              <pre style={{ marginTop: '0.5rem', padding: '0.625rem', backgroundColor: '#faf6ee', border: '1px solid #e9e4da', borderRadius: '0.375rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: '0.7rem', color: '#443f37', margin: '0.5rem 0 0 0' }}>
                {errorDetails}
              </pre>
            </details>
          </div>
        </div>
      </body>
    </html>
  )
}

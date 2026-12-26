'use client'

import { useEffect } from 'react'

export function SWRegister() {
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      !('serviceWorker' in navigator) ||
      process.env.NODE_ENV !== 'production'
    ) {
      return
    }

    const register = () => {
      navigator.serviceWorker
        .register('/sw.js', { updateViaCache: 'none' })
        .then((registration) => {
          // Proactively check for updated service workers when the PWA opens
          registration.update().catch(() => {})

          registration.onupdatefound = () => {
            const installingWorker = registration.installing
            if (!installingWorker) return

            installingWorker.onstatechange = () => {
              if (installingWorker.state === 'installed' && navigator.serviceWorker.controller) {
                installingWorker.postMessage({ type: 'SKIP_WAITING' })
                window.dispatchEvent(new CustomEvent('pwa-update-available'))
              }
            }
          }
        })
        .catch((error) => {
          console.warn('PWA ServiceWorker registration notice:', error)
        })
    }

    if (document.readyState === 'complete') {
      register()
    } else {
      window.addEventListener('load', register, { once: true })
    }
  }, [])

  return null
}

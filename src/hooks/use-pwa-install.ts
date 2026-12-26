'use client'

import { useState, useEffect, useCallback } from 'react'

export interface PWAInstallState {
  isInstallable: boolean
  isInstalled: boolean
  isIOS: boolean
  promptInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

declare global {
  interface Window {
    __pwaInstallPrompt?: BeforeInstallPromptEvent | null
  }
}

let deferredPrompt: BeforeInstallPromptEvent | null = null

function getAvailablePrompt(): BeforeInstallPromptEvent | null {
  if (deferredPrompt) return deferredPrompt
  if (typeof window !== 'undefined' && window.__pwaInstallPrompt) {
    deferredPrompt = window.__pwaInstallPrompt
    return deferredPrompt
  }
  return null
}

export function usePWAInstall(): PWAInstallState {
  const [isInstallable, setIsInstallable] = useState(false)
  const [isInstalled, setIsInstalled] = useState(false)
  const [isIOS, setIsIOS] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined') return

    const standaloneQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: standalone)')
        : null

    const updateInstalledState = () => {
      const isStandalone =
        Boolean(standaloneQuery?.matches) ||
        (window.navigator as Navigator & { standalone?: boolean }).standalone === true ||
        document.referrer.includes('android-app://')
      setIsInstalled(isStandalone)
    }

    updateInstalledState()

    const userAgent = window.navigator.userAgent.toLowerCase()
    setIsIOS(/iphone|ipad|ipod/.test(userAgent))

    // Pick up any event captured globally before this component mounted
    if (getAvailablePrompt()) {
      setIsInstallable(true)
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault()
      deferredPrompt = e as BeforeInstallPromptEvent
      window.__pwaInstallPrompt = deferredPrompt
      setIsInstallable(true)
    }

    const handleInstallReady = () => {
      if (getAvailablePrompt()) {
        setIsInstallable(true)
      }
    }

    const handleAppInstalled = () => {
      deferredPrompt = null
      window.__pwaInstallPrompt = null
      setIsInstallable(false)
      setIsInstalled(true)
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    window.addEventListener('pwa-install-ready', handleInstallReady)
    window.addEventListener('appinstalled', handleAppInstalled)
    standaloneQuery?.addEventListener?.('change', updateInstalledState)

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      window.removeEventListener('pwa-install-ready', handleInstallReady)
      window.removeEventListener('appinstalled', handleAppInstalled)
      standaloneQuery?.removeEventListener?.('change', updateInstalledState)
    }
  }, [])

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const promptEvent = getAvailablePrompt()
    if (!promptEvent) return 'unavailable'

    try {
      await promptEvent.prompt()
      const choiceResult = await promptEvent.userChoice
      // A beforeinstallprompt event can only be used once
      deferredPrompt = null
      if (typeof window !== 'undefined') {
        window.__pwaInstallPrompt = null
      }
      setIsInstallable(false)

      if (choiceResult.outcome === 'accepted') {
        setIsInstalled(true)
        return 'accepted'
      }
      return 'dismissed'
    } catch (err) {
      console.warn('PWA install prompt notice:', err)
      return 'unavailable'
    }
  }, [])

  return {
    isInstallable,
    isInstalled,
    isIOS,
    promptInstall,
  }
}

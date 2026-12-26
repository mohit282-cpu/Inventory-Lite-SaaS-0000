'use client'

import { useState } from 'react'
import { usePWAInstall } from '@/hooks/use-pwa-install'
import { Button } from '@/components/ui/button'
import { Download, Share2, PlusSquare, CheckCircle2, X, MoreVertical } from 'lucide-react'

export function InstallAppButton({ className = '' }: { className?: string }) {
  const { isInstallable, isInstalled, isIOS, promptInstall } = usePWAInstall()
  const [showInstructions, setShowInstructions] = useState(false)
  const [isPrompting, setIsPrompting] = useState(false)

  if (isInstalled) {
    return (
      <div
        className={`inline-flex items-center text-xs font-medium text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-md border border-emerald-200/70 ${className}`}
      >
        <CheckCircle2 className="w-3.5 h-3.5 mr-1 text-emerald-700" /> Installed
      </div>
    )
  }

  const handleInstallClick = async () => {
    if (isPrompting) return

    if (isInstallable) {
      setIsPrompting(true)
      try {
        const result = await promptInstall()
        if (result === 'unavailable') {
          setShowInstructions(true)
        }
      } finally {
        setIsPrompting(false)
      }
      return
    }

    setShowInstructions(true)
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={isPrompting}
        onClick={handleInstallClick}
        className={`border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100 hover:text-indigo-900 font-medium h-8 text-xs shadow-none ${className}`}
      >
        <Download className="w-3.5 h-3.5 mr-1.5 text-indigo-700" />
        {isPrompting ? 'Opening...' : 'Install App'}
      </Button>

      {showInstructions && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Install Inventory Lite"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs"
        >
          <div className="bg-white rounded-lg p-5 max-w-sm w-full shadow-lg border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-semibold text-slate-900 text-sm flex items-center gap-2">
                <Download className="w-4 h-4 text-indigo-700" />
                {isIOS ? 'Install on iPhone / iPad' : 'Install Inventory Lite'}
              </h3>
              <button
                type="button"
                onClick={() => setShowInstructions(false)}
                aria-label="Close modal"
                className="text-slate-500 hover:text-slate-800 p-1 rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <div className="space-y-3 text-xs text-slate-700">
                <p className="leading-relaxed">
                  Install <strong>Inventory Lite</strong> on your Home Screen for fullscreen app access:
                </p>
                <div className="space-y-2.5">
                  <div className="flex items-center gap-3">
                    <Share2 className="w-4 h-4 text-indigo-700 shrink-0" />
                    <span><strong>Step 1:</strong> Tap the <strong>Share</strong> button in Safari.</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <PlusSquare className="w-4 h-4 text-indigo-700 shrink-0" />
                    <span><strong>Step 2:</strong> Tap <strong>&quot;Add to Home Screen&quot;</strong>.</span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs text-slate-700">
                <p className="leading-relaxed">
                  Your browser has not shown the automatic install prompt yet. You can install it manually in 2 steps:
                </p>
                <div className="space-y-2.5">
                  <div className="flex items-center gap-3">
                    <MoreVertical className="w-4 h-4 text-indigo-700 shrink-0" />
                    <span><strong>Step 1:</strong> Open the browser menu (<strong>⋮</strong> or <strong>⋯</strong>).</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <Download className="w-4 h-4 text-indigo-700 shrink-0" />
                    <span><strong>Step 2:</strong> Tap <strong>&quot;Install app&quot;</strong> or <strong>&quot;Add to Home screen&quot;</strong>.</span>
                  </div>
                </div>
              </div>
            )}

            <Button
              type="button"
              onClick={() => setShowInstructions(false)}
              className="w-full"
            >
              Got it
            </Button>
          </div>
        </div>
      )}
    </>
  )
}

"use client"

import React from 'react'

/**
 * Next.js App Router Template — Smooth GPU-Accelerated Page Transitions
 *
 * Re-mounts on route changes to provide subtle fade + lift transitions.
 * Respects `prefers-reduced-motion: reduce` via globals.css.
 */
export default function AppTemplate({ children }: { children: React.ReactNode }) {
  return <div className="page-transition-enter">{children}</div>
}

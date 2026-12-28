'use client'

import React from 'react'

/**
 * Root Route Transition Template
 *
 * Re-mounts on every route change to give landing/auth/docs pages the same
 * subtle fade + lift transition the /app shell already has (app/template.tsx).
 * Animation-only (opacity/transform) so it never causes layout shift, and it
 * respects `prefers-reduced-motion: reduce` via globals.css.
 */
export default function RootTemplate({ children }: { children: React.ReactNode }) {
  return <div className="page-transition-enter">{children}</div>
}

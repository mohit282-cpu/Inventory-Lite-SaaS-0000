import { test, expect } from '@playwright/test'

/**
 * Overflow Guard
 *
 * Asserts that public pages never produce a horizontal scrollbar at mobile
 * and tablet widths (a classic responsive-regression symptom: one wide
 * table, hero, or pre block forcing the whole document to scroll sideways).
 */

const PUBLIC_PAGES = ['/', '/auth/login', '/auth/signup', '/contact', '/demo', '/privacy', '/terms']

const VIEWPORTS = [
  { name: 'mobile', width: 375, height: 812 },
  { name: 'tablet', width: 768, height: 1024 },
] as const

for (const vp of VIEWPORTS) {
  test.describe(`Overflow guard @ ${vp.name} (${vp.width}x${vp.height})`, () => {
    test.use({ viewport: { width: vp.width, height: vp.height } })

    for (const path of PUBLIC_PAGES) {
      test(`${path} has no horizontal overflow`, async ({ page }) => {
        await page.goto(path, { waitUntil: 'load' })
        // Wait for hydration/first paint of the main content. Auth pages hide
        // their marketing hero panel on small viewports, so require visibility.
        await expect(
          page.locator('h1:visible, h2:visible, main:visible, form:visible').first()
        ).toBeVisible({ timeout: 20000 })
        // Allow entry transitions to settle before measuring
        await page.waitForTimeout(400)

        const metrics = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }))

        expect(
          metrics.scrollWidth,
          `horizontal overflow on ${path}: scrollWidth=${metrics.scrollWidth} > clientWidth=${metrics.clientWidth}`
        ).toBeLessThanOrEqual(metrics.clientWidth + 1)
      })
    }
  })
}

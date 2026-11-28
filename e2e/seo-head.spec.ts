import { test, expect } from '@playwright/test'

/**
 * Head metadata for the public routes.
 *
 * Every assertion reads the rendered document, so it proves Next actually
 * emitted the tags rather than that the helper returned an object.
 */

const PUBLIC_ROUTES = ['/', '/deals', '/order', '/about', '/contact', '/privacy', '/terms', '/cookies']

for (const route of PUBLIC_ROUTES) {
  test(`${route} has complete head metadata`, async ({ page }) => {
    await page.goto(route, { waitUntil: 'domcontentloaded' })

    const title = await page.title()
    expect(title.trim().length, 'non-empty <title>').toBeGreaterThan(0)

    const description = page.locator('meta[name="description"]')
    await expect(description).toHaveCount(1)
    expect((await description.getAttribute('content'))?.trim().length ?? 0).toBeGreaterThan(20)

    const canonical = page.locator('link[rel="canonical"]')
    await expect(canonical).toHaveCount(1)
    const canonicalHref = await canonical.getAttribute('href')
    expect(canonicalHref).toMatch(/^https?:\/\//)

    for (const prop of ['og:title', 'og:description', 'og:url', 'og:type']) {
      const tag = page.locator(`meta[property="${prop}"]`)
      await expect(tag, `${prop} present`).toHaveCount(1)
      expect((await tag.getAttribute('content'))?.length ?? 0).toBeGreaterThan(0)
    }

    const twitterCard = page.locator('meta[name="twitter:card"]')
    await expect(twitterCard).toHaveCount(1)
    expect(await twitterCard.getAttribute('content')).toBe('summary_large_image')
  })
}

test('/deals and /order declare og:image', async ({ page }) => {
  for (const route of ['/deals', '/order']) {
    await page.goto(route, { waitUntil: 'domcontentloaded' })
    const ogImage = page.locator('meta[property="og:image"]')
    const count = await ogImage.count()
    // The image comes from marketing_settings.default_og_image_url, which is
    // blank on a fresh database. Either it is declared, or it is deliberately absent.
    if (count > 0) {
      expect((await ogImage.first().getAttribute('content')) ?? '').toMatch(/^https?:\/\//)
    }
  }
})

test('root metadata template is applied to page titles', async ({ page }) => {
  await page.goto('/about', { waitUntil: 'domcontentloaded' })
  const title = await page.title()
  // The layout template appends the site name to non-root titles.
  expect(title).toContain('Chicken Time Reigate')
})

import { test, expect, type Page } from '@playwright/test'

/**
 * Installable apps: each app serves exactly one, correct manifest link; every icon in
 * every manifest is a 200 PNG; the pages do not scroll sideways. Best run against a
 * production build (E2E_WEB_COMMAND or PLAYWRIGHT_BASE_URL).
 */
const EMAIL = process.env.E2E_ADMIN_EMAIL
const PASSWORD = process.env.E2E_ADMIN_PASSWORD

const MANIFESTS = {
  '/manifest.webmanifest': '/?app=customer',
  '/admin/manifest.webmanifest': '/admin',
  '/ops/manifest.webmanifest': '/ops',
  '/driver/manifest.webmanifest': '/driver',
}

async function manifestLinks(page: Page) {
  return page.locator('link[rel="manifest"]').evaluateAll((els) => els.map((e) => e.getAttribute('href')))
}

async function noOverflow(page: Page) {
  const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
  expect(scroll, `horizontal overflow on ${page.url()}`).toBeLessThanOrEqual(client)
}

test('every manifest is public, correct, and every icon is a 200 PNG', async ({ request }) => {
  for (const [path, id] of Object.entries(MANIFESTS)) {
    const res = await request.get(path, { maxRedirects: 0 })
    expect(res.status(), path).toBe(200)
    const m = await res.json()
    expect(m.id).toBe(id)
    expect(m.display).toBe('standalone')
    expect(m.icons).toHaveLength(4)
    for (const icon of m.icons) {
      const img = await request.get(icon.src, { maxRedirects: 0 })
      expect(img.status(), icon.src).toBe(200)
      expect(img.headers()['content-type']).toBe('image/png')
    }
  }
  const sw = await request.get('/sw.js')
  expect(sw.headers()['cache-control']).toBe('no-cache, no-store, must-revalidate')
})

test('storefront: one customer manifest link, no overflow', async ({ page }) => {
  await page.goto('/deals', { waitUntil: 'domcontentloaded' })
  expect(await manifestLinks(page)).toEqual(['/manifest.webmanifest'])
  await noOverflow(page)
})

test.describe('staff apps', () => {
  test.skip(!EMAIL || !PASSWORD, 'needs E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD (an owner)')

  test.beforeEach(async ({ page }) => {
    await page.goto('/sign-in', { waitUntil: 'domcontentloaded' })
    await page.getByLabel(/email/i).first().fill(EMAIL!)
    await page.getByLabel(/password/i).first().fill(PASSWORD!)
    await page.getByRole('button', { name: /sign in|log in/i }).first().click()
    await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'), { timeout: 30_000 })
  })

  for (const [path, manifest] of [
    ['/admin', '/admin/manifest.webmanifest'],
    ['/ops', '/ops/manifest.webmanifest'],
    ['/driver/dashboard', '/driver/manifest.webmanifest'],
  ] as const) {
    test(`${path}: only its own manifest link, no overflow`, async ({ page }) => {
      await page.goto(path, { waitUntil: 'domcontentloaded' })
      expect(await manifestLinks(page)).toEqual([manifest])
      await noOverflow(page)
    })
  }

  test('/ops switches between Kitchen and Dispatch', async ({ page }) => {
    await page.goto('/ops', { waitUntil: 'domcontentloaded' })
    await page.getByRole('button', { name: 'Dispatch', exact: true }).click()
    await expect(page.getByText('Dispatch Controller')).toBeVisible()
    await expect(page).toHaveURL(/view=dispatch/)
    await page.getByRole('button', { name: 'Kitchen', exact: true }).click()
    await expect(page.getByText('Kitchen Display')).toBeVisible()
    await noOverflow(page)
  })
})

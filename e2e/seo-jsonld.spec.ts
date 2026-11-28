import { test, expect } from '@playwright/test'

/**
 * JSON-LD structured data.
 *
 * Parses every ld+json block on the page. A block that fails JSON.parse is a
 * real defect: Google silently drops the whole node when the script is malformed.
 */

async function ldJsonBlocks(page: import('@playwright/test').Page) {
  const scripts = page.locator('script[type="application/ld+json"]')
  const count = await scripts.count()
  const blocks: Array<Record<string, unknown>> = []
  for (let i = 0; i < count; i++) {
    const raw = (await scripts.nth(i).textContent()) ?? ''
    blocks.push(JSON.parse(raw) as Record<string, unknown>)
  }
  return blocks
}

test('every page emits parseable JSON-LD with an @type', async ({ page }) => {
  for (const route of ['/', '/deals', '/order', '/contact']) {
    await page.goto(route, { waitUntil: 'domcontentloaded' })
    const blocks = await ldJsonBlocks(page)
    expect(blocks.length, `${route} has structured data`).toBeGreaterThan(0)

    for (const block of blocks) {
      expect(block['@context']).toBe('https://schema.org')
      const graph = block['@graph'] as Array<Record<string, unknown>> | undefined
      const nodes = graph ?? [block]
      for (const node of nodes) {
        expect(node['@type'], 'every node declares @type').toBeTruthy()
      }
    }
  }
})

test('the site-wide Restaurant node carries NAP and hours', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' })
  const blocks = await ldJsonBlocks(page)
  const restaurant = blocks
    .flatMap((b) => ((b['@graph'] as Array<Record<string, unknown>>) ?? [b]))
    .find((n) => n['@type'] === 'FastFoodRestaurant')

  expect(restaurant, 'FastFoodRestaurant node present').toBeTruthy()
  expect(String(restaurant!['@id'])).toMatch(/#restaurant$/)
  expect(String(restaurant!.url)).toMatch(/^https?:\/\//)

  // Hours come from store_settings; the local seed has them, so they must appear.
  const hours = restaurant!.openingHoursSpecification as Array<Record<string, unknown>>
  expect(Array.isArray(hours)).toBe(true)
  expect(hours.length).toBeGreaterThan(0)
  expect(hours[0]['@type']).toBe('OpeningHoursSpecification')
})

test('/deals publishes an OfferCatalog of live deals', async ({ page }) => {
  await page.goto('/deals', { waitUntil: 'domcontentloaded' })
  const blocks = await ldJsonBlocks(page)
  const catalog = blocks.find((b) => b['@type'] === 'OfferCatalog')

  // A database with no live deals legitimately emits no catalog.
  if (!catalog) test.skip(true, 'no live deals in the local database')

  expect(catalog!['@type']).toBe('OfferCatalog')
  const offers = catalog!.itemListElement as Array<Record<string, unknown>>
  expect(offers.length).toBeGreaterThan(0)
  for (const offer of offers) {
    expect(offer['@type']).toBe('Offer')
    expect(String(offer.url)).toMatch(/^https?:\/\//)
    if (offer.price !== undefined) expect(offer.priceCurrency).toBe('GBP')
  }
})

test('/order publishes a Menu grouped by section', async ({ page }) => {
  await page.goto('/order', { waitUntil: 'domcontentloaded' })
  const blocks = await ldJsonBlocks(page)
  const menu = blocks.find((b) => b['@type'] === 'Menu')

  if (!menu) test.skip(true, 'no menu items in the local database')

  const sections = menu!.hasMenuSection as Array<Record<string, unknown>>
  expect(sections.length).toBeGreaterThan(0)
  expect(sections[0]['@type']).toBe('MenuSection')
})

test('FAQ Page appears on /contact only when the FAQ is non-empty', async ({ page }) => {
  await page.goto('/contact', { waitUntil: 'domcontentloaded' })
  const blocks = await ldJsonBlocks(page)
  const faq = blocks.find((b) => b['@type'] === 'FAQPage')

  // The schema and the visible list are rendered from the same settings: if one
  // exists, so must the other.
  const visible = page.locator('#faq-heading')
  const visibleCount = await visible.count()

  if (faq) {
    expect(visibleCount, 'visible FAQ section accompanies FAQPage JSON-LD').toBe(1)
    const questions = faq.mainEntity as Array<Record<string, unknown>>
    expect(questions.length).toBeGreaterThan(0)
  } else {
    expect(visibleCount, 'no visible FAQ when no schema').toBe(0)
  }
})

test('FAQPage is not injected site-wide', async ({ page }) => {
  for (const route of ['/', '/deals', '/order']) {
    await page.goto(route, { waitUntil: 'domcontentloaded' })
    const blocks = await ldJsonBlocks(page)
    expect(blocks.some((b) => b['@type'] === 'FAQPage'), `${route} has no FAQPage`).toBe(false)
  }
})

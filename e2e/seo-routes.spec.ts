import { test, expect } from '@playwright/test'

/**
 * robots.txt and sitemap.xml as served by Next from app/robots.ts and
 * app/sitemap.ts. These assertions read the real HTTP responses.
 */

test('/robots.txt is served and blocks private areas', async ({ request, baseURL }) => {
  const res = await request.get('/robots.txt')
  expect(res.status()).toBe(200)

  const body = await res.text()
  expect(body).toContain('User-Agent: *')
  expect(body).toContain('Allow: /')

  for (const blocked of ['/admin', '/kitchen', '/account', '/checkout', '/api/']) {
    expect(body, `robots blocks ${blocked}`).toContain(`Disallow: ${blocked}`)
  }

  expect(body).toMatch(/Sitemap: https?:\/\/.+\/sitemap\.xml/)
  expect(body).toContain(String(baseURL).replace(/\/$/, ''))
})

test('/sitemap.xml is valid XML and lists the public pages', async ({ request }) => {
  const res = await request.get('/sitemap.xml')
  expect(res.status()).toBe(200)
  expect(res.headers()['content-type'] ?? '').toMatch(/xml/)

  const xml = await res.text()
  expect(xml).toContain('<urlset')
  expect(xml).toContain('<loc>')

  for (const path of ['/order', '/deals', '/about', '/contact', '/privacy', '/terms', '/cookies']) {
    // Next emits absolute <loc> values, so match the path at the end of a loc.
    expect(xml, `sitemap lists ${path}`).toMatch(new RegExp(`<loc>[^<]*${path}</loc>`))
  }

  // Never advertise a private area.
  for (const privatePath of ['/admin', '/kitchen', '/account', '/checkout', '/api/']) {
    expect(xml, `sitemap excludes ${privatePath}`).not.toMatch(new RegExp(`<loc>[^<]*${privatePath}`))
  }
})

test('sitemap entries carry lastmod and priority', async ({ request }) => {
  const res = await request.get('/sitemap.xml')
  const xml = await res.text()
  expect(xml).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}/)
  expect(xml).toMatch(/<priority>/)
})

test('/robots.txt names the AI search and training crawlers and blocks dispatch', async ({ request }) => {
  const body = await (await request.get('/robots.txt')).text()
  for (const bot of ['OAI-SearchBot', 'PerplexityBot', 'Claude-SearchBot', 'GPTBot', 'ClaudeBot', 'Google-Extended', 'CCBot', 'Bytespider']) {
    expect(body, `robots names ${bot}`).toContain(`User-Agent: ${bot}`)
  }
  expect(body).toContain('Disallow: /dispatch')
  expect(body).toContain('Allow: /llms.txt')
})

test('/llms.txt is markdown with order links, or a clean 404 when switched off', async ({ request }) => {
  const res = await request.get('/llms.txt')
  expect([200, 404]).toContain(res.status())
  if (res.status() === 404) return
  expect(res.headers()['content-type']).toBe('text/markdown; charset=utf-8')
  const body = await res.text()
  expect(body.startsWith('# ')).toBe(true)
  expect(body).toMatch(/\[Order online\]\(https?:\/\/[^)]+\/order\)/)
  expect(body).not.toMatch(/01737 000 000|High Street/)
})

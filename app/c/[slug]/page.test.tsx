import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { isValidElement } from 'react'
import { canSkipIdentityLookup, decideMaintenanceAccess } from '@/lib/maintenance/gate'

const DEAL = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
type Row = Record<string, unknown>
let campaign: Row | null
let dealImage: string | null
let siteImage: string | null

vi.mock('@/lib/marketing/campaigns-server', async () => {
  const { toCampaignRow } = await import('@/lib/marketing/campaigns')
  return {
    getCampaignBySlug: async (slug: string) => (campaign && campaign.slug === slug ? toCampaignRow(campaign) : null),
    getDealImage: async (id: string | null) => (id === DEAL ? dealImage : null),
  }
})
vi.mock('@/lib/seo/page-seo', () => ({
  SITE_NAME: 'Chicken Time Reigate',
  loadSeoContext: async () => ({ siteUrl: 'https://newchickentime.com', settings: { default_og_image_url: siteImage }, store: {} }),
}))
const notFound = vi.fn(() => { throw new Error('NEXT_NOT_FOUND') })
const redirect = vi.fn(() => { throw new Error('NEXT_REDIRECT') })
vi.mock('next/navigation', () => ({ notFound: () => notFound(), redirect: () => redirect(), useRouter: () => ({ replace: vi.fn() }) }))

import CampaignPage, { generateMetadata } from './page'

const props = (slug: string) => ({ params: Promise.resolve({ slug }) })

beforeEach(() => {
  notFound.mockClear()
  redirect.mockClear()
  dealImage = 'https://sb.test/deal.jpg'
  siteImage = '/og.png'
  campaign = {
    id: '11111111-2222-4333-8444-555555555555', slug: 'friday-wings-x9a2', name: 'Friday wings',
    target_path: `/deals/${DEAL}`, deal_id: DEAL, menu_item_id: null, platform: 'whatsapp', utm_campaign: 'friday-wings',
    og_title: 'Friday Wings – £5.99', og_description: 'Crispy wings, Reigate.', image_url: 'https://sb.test/campaign.png', generated_copy: {},
  }
})

describe('/c/[slug] metadata', () => {
  it('emits the campaign og: card and a summary_large_image X card', async () => {
    const meta = await generateMetadata(props('friday-wings-x9a2'))
    expect(meta.openGraph).toMatchObject({
      title: 'Friday Wings – £5.99',
      description: 'Crispy wings, Reigate.',
      url: 'https://newchickentime.com/c/friday-wings-x9a2',
      images: [{ url: 'https://sb.test/campaign.png', alt: 'Friday Wings – £5.99' }],
    })
    expect(meta.twitter).toMatchObject({ card: 'summary_large_image', images: ['https://sb.test/campaign.png'] })
    expect(meta.title).toEqual({ absolute: 'Friday Wings – £5.99' })
  })

  it('falls back to the deal photo, then the site share image', async () => {
    campaign!.image_url = null
    expect((await generateMetadata(props('friday-wings-x9a2'))).openGraph).toMatchObject({ images: [{ url: 'https://sb.test/deal.jpg' }] })
    dealImage = null
    expect((await generateMetadata(props('friday-wings-x9a2'))).openGraph).toMatchObject({ images: [{ url: 'https://newchickentime.com/og.png' }] })
  })

  it('404s an unknown or malformed slug', async () => {
    await expect(generateMetadata(props('nope-0000'))).rejects.toThrow('NEXT_NOT_FOUND')
    await expect(CampaignPage(props('../admin'))).rejects.toThrow('NEXT_NOT_FOUND')
  })
})

describe('/c/[slug] page', () => {
  it('renders the card (200 HTML) and never redirects on the server', async () => {
    const el = await CampaignPage(props('friday-wings-x9a2'))
    expect(isValidElement(el)).toBe(true)
    expect(redirect).not.toHaveBeenCalled()
    expect((el as { props: Record<string, unknown> }).props).toMatchObject({
      title: 'Friday Wings – £5.99',
      href: `/deals/${DEAL}?utm_source=whatsapp&utm_medium=social&utm_campaign=friday-wings`,
    })
    const src = readFileSync(path.join(__dirname, 'page.tsx'), 'utf8')
    expect(src).not.toMatch(/\b(redirect|permanentRedirect)\s*\(/)
  })

  it('sends people to the home page if a stored target is not on the allow-list', async () => {
    campaign!.target_path = 'https://evil.example'
    const el = await CampaignPage(props('friday-wings-x9a2'))
    expect((el as { props: { href: string } }).props.href).toMatch(/^\/\?utm_source=whatsapp/)
  })
})

describe('/c/* through the proxy', () => {
  it('needs no session lookup and stays open during maintenance', () => {
    expect(canSkipIdentityLookup({ pathname: '/c/friday-wings-x9a2', maintenanceOn: false, hasSessionCookie: false })).toBe(true)
    expect(decideMaintenanceAccess({ pathname: '/c/friday-wings-x9a2', search: '', maintenanceOn: true, signedIn: false, isStaff: false }))
      .toEqual({ type: 'allow' })
  })
})

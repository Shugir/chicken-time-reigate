import { describe, expect, it } from 'vitest'
import { buildMetadata, withPageCopy } from './metadata'
import type { SeoOverride } from '../marketing-settings'

const BASE = {
  siteUrl: 'https://newchickentime.com',
  path: '/deals',
  fallbackTitle: 'Deals',
  fallbackDescription: 'Hot deals in Reigate.',
  defaultOgImage: 'https://newchickentime.com/og.jpg',
  siteName: 'Chicken Time Reigate',
}

const meta = (overrides: Record<string, SeoOverride> = {}) => buildMetadata({ ...BASE, overrides })

describe('buildMetadata', () => {
  it('auto-generates title and description when no override exists', () => {
    const m = meta()
    expect(m.title).toBe('Deals')
    expect(m.description).toBe('Hot deals in Reigate.')
  })

  it('puts a custom override ahead of the auto value', () => {
    const m = meta({ '/deals': { title: 'Deals in Reigate', description: 'Save on bundles.' } })
    expect(m.title).toBe('Deals in Reigate')
    expect(m.description).toBe('Save on bundles.')
  })

  it('falls back to the auto value when an override is blank', () => {
    const m = meta({ '/deals': { title: '', description: '' } })
    expect(m.title).toBe('Deals')
    expect(m.description).toBe('Hot deals in Reigate.')
  })

  it('ignores an override stored for a different route', () => {
    const m = meta({ '/order': { title: 'Menu' } })
    expect(m.title).toBe('Deals')
  })

  it('emits an absolute canonical for the route', () => {
    expect(meta().alternates?.canonical).toBe('https://newchickentime.com/deals')
  })

  it('uses the default OG image when none is overridden', () => {
    const og = buildMetadata({ ...BASE, overrides: {} }).openGraph as { images: Array<{ url: string }> }
    expect(og.images[0].url).toBe('https://newchickentime.com/og.jpg')
  })

  it('prefers a route OG image over the default', () => {
    const og = buildMetadata({
      ...BASE,
      overrides: { '/deals': { ogImage: 'https://cdn.example.com/deals.jpg' } },
    }).openGraph as { images: Array<{ url: string }> }
    expect(og.images[0].url).toBe('https://cdn.example.com/deals.jpg')
  })

  it('prefers a page-supplied image over the override default', () => {
    const og = buildMetadata({
      ...BASE,
      image: 'https://cdn.example.com/page.jpg',
      overrides: { '/deals': { ogImage: 'https://cdn.example.com/deals.jpg' } },
    }).openGraph as { images: Array<{ url: string }> }
    expect(og.images[0].url).toBe('https://cdn.example.com/page.jpg')
  })

  it('sets og:title, og:description and og:url from the resolved values', () => {
    const og = buildMetadata({ ...BASE, overrides: {} }).openGraph as Record<string, unknown>
    expect(og.title).toBe('Deals')
    expect(og.description).toBe('Hot deals in Reigate.')
    expect(og.url).toBe('https://newchickentime.com/deals')
    expect(og.siteName).toBe('Chicken Time Reigate')
    expect(og.type).toBe('website')
  })

  it('emits a summary_large_image twitter card', () => {
    const tw = buildMetadata({ ...BASE, overrides: {} }).twitter as Record<string, unknown>
    expect(tw.card).toBe('summary_large_image')
  })

  it('truncates an overlong description to 160 characters on a word boundary', () => {
    const long = 'word '.repeat(60).trim()
    const m = buildMetadata({ ...BASE, fallbackDescription: long, overrides: {} })
    expect((m.description as string).length).toBeLessThanOrEqual(160)
    expect((m.description as string).endsWith('word')).toBe(true)
  })

  it('marks admin routes noindex', () => {
    const m = buildMetadata({ ...BASE, path: '/admin/marketing', overrides: {} })
    const robots = m.robots as { index: boolean; follow: boolean }
    expect(robots.index).toBe(false)
    expect(robots.follow).toBe(false)
  })

  it('allows indexing on public routes', () => {
    const robots = buildMetadata({ ...BASE, overrides: {} }).robots as { index: boolean; follow: boolean }
    expect(robots.index).toBe(true)
    expect(robots.follow).toBe(true)
  })
})

describe('withPageCopy', () => {
  const blank = {
    seo_overrides: { '/deals': { title: 'Old deals', ogImage: '/d.jpg' }, '/about': { title: 'About' } },
    seo_home_title: null, seo_home_description: null,
    seo_deals_title: null, seo_deals_description: null,
    seo_menu_title: null, seo_menu_description: null,
  }

  it('leaves the overrides untouched when the page copy is blank', () => {
    expect(withPageCopy(blank)).toEqual(blank.seo_overrides)
  })

  it('lets page copy beat the older override, keeping fields it does not set', () => {
    const out = withPageCopy({ ...blank, seo_deals_title: 'Reigate Chicken Deals', seo_home_description: 'Home copy' })
    expect(out['/deals']).toEqual({ title: 'Reigate Chicken Deals', ogImage: '/d.jpg' })
    expect(out['/']).toEqual({ description: 'Home copy' })
    expect(out['/about']).toEqual({ title: 'About' })
  })

  it('maps the menu copy onto /order', () => {
    expect(withPageCopy({ ...blank, seo_menu_title: 'Menu' })['/order']).toEqual({ title: 'Menu' })
  })
})

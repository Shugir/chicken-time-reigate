import { describe, expect, it } from 'vitest'
/* eslint-disable @typescript-eslint/no-explicit-any --
   These assertions walk nested schema.org dictionaries whose exact shape is
   what the test is checking. A precise type per node would restate the
   implementation and stop the test from catching a wrong shape. */
import {
  buildBreadcrumbSchema,
  buildFaqSchema,
  buildMenuSchema,
  buildOfferCatalog,
  buildRestaurantSchema,
  combineGraph,
  schemaScript,
} from './jsonld'
import type { BusinessHours } from '../store-status'

const HOURS: BusinessHours = {
  monday:    { enabled: true,  open: '11:00', close: '22:00' },
  tuesday:   { enabled: true,  open: '11:00', close: '22:00' },
  wednesday: { enabled: false, open: '11:00', close: '22:00' },
  thursday:  { enabled: true,  open: '11:00', close: '22:00' },
  friday:    { enabled: true,  open: '11:00', close: '23:00' },
  saturday:  { enabled: true,  open: '11:00', close: '23:00' },
  sunday:    { enabled: true,  open: '12:00', close: '21:00' },
}

const RESTAURANT = {
  siteUrl: 'https://newchickentime.com',
  name: 'Chicken Time Reigate',
  legalName: 'Chicken Time Ltd',
  streetAddress: 'High Street',
  addressLocality: 'Reigate',
  addressRegion: 'Surrey',
  postalCode: 'RH2 9AZ',
  addressCountry: 'GB',
  phone: '01737 000000',
  priceRange: '££',
  servesCuisine: ['Fried Chicken'],
  menuPath: '/order',
  hours: HOURS,
  imageUrl: 'https://newchickentime.com/og.jpg',
}

describe('buildRestaurantSchema', () => {
  it('produces a FastFoodRestaurant node with a stable @id', () => {
    const s = buildRestaurantSchema(RESTAURANT) as Record<string, unknown>
    expect(s['@type']).toBe('FastFoodRestaurant')
    expect(s['@id']).toBe('https://newchickentime.com/#restaurant')
  })

  it('carries the full NAP block', () => {
    const s = buildRestaurantSchema(RESTAURANT) as any
    expect(s.address).toEqual({
      '@type': 'PostalAddress',
      streetAddress: 'High Street',
      addressLocality: 'Reigate',
      addressRegion: 'Surrey',
      postalCode: 'RH2 9AZ',
      addressCountry: 'GB',
    })
    expect(s.telephone).toBe('01737 000000')
  })

  it('converts business hours to openingHoursSpecification', () => {
    const s = buildRestaurantSchema(RESTAURANT) as any
    expect(s.openingHoursSpecification).toHaveLength(6)
    expect(s.openingHoursSpecification[0]).toEqual({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: 'Monday',
      opens: '11:00',
      closes: '22:00',
    })
    expect(s.openingHoursSpecification.every((o: any) => o.dayOfWeek !== 'Wednesday')).toBe(true)
  })

  it('keeps an overnight close as-is (closes before opens means the next morning)', () => {
    const late = { ...HOURS, friday: { enabled: true, open: '11:00', close: '01:00' } }
    const s = buildRestaurantSchema({ ...RESTAURANT, hours: late }) as any
    expect(s.openingHoursSpecification.find((o: any) => o.dayOfWeek === 'Friday')).toEqual({
      '@type': 'OpeningHoursSpecification', dayOfWeek: 'Friday', opens: '11:00', closes: '01:00',
    })
  })

  it('omits openingHoursSpecification when hours are null', () => {
    const s = buildRestaurantSchema({ ...RESTAURANT, hours: null }) as Record<string, unknown>
    expect(s.openingHoursSpecification).toBeUndefined()
  })

  it('builds the menu URL from the site URL and menu path', () => {
    const s = buildRestaurantSchema(RESTAURANT) as any
    expect(s.hasMenu).toBe('https://newchickentime.com/order')
  })

  it('includes servesCuisine and priceRange', () => {
    const s = buildRestaurantSchema(RESTAURANT) as any
    expect(s.servesCuisine).toEqual(['Fried Chicken'])
    expect(s.priceRange).toBe('££')
  })

  it('drops blank optional fields instead of emitting empty strings', () => {
    const s = buildRestaurantSchema({ ...RESTAURANT, phone: null, imageUrl: null }) as Record<string, unknown>
    expect('telephone' in s).toBe(false)
    expect('image' in s).toBe(false)
  })
})

describe('buildOfferCatalog', () => {
  const deals = [
    { name: 'Family Feast', price: 24.99, description: '8 pieces', url: '/order/deal/a', image: null },
    { name: 'Percent Deal', price: null, description: '', url: '/order/deal/b', image: null },
  ]

  it('wraps every deal in an Offer', () => {
    const c = buildOfferCatalog({ siteUrl: 'https://newchickentime.com', deals }) as any
    expect(c['@type']).toBe('OfferCatalog')
    expect(c.itemListElement).toHaveLength(2)
    expect(c.itemListElement[0]['@type']).toBe('Offer')
  })

  it('formats prices as a decimal string with GBP currency', () => {
    const c = buildOfferCatalog({ siteUrl: 'https://newchickentime.com', deals }) as any
    expect(c.itemListElement[0].price).toBe('24.99')
    expect(c.itemListElement[0].priceCurrency).toBe('GBP')
  })

  it('skips an Offer price for a percentage deal with no fixed price', () => {
    const c = buildOfferCatalog({ siteUrl: 'https://newchickentime.com', deals }) as any
    expect('price' in c.itemListElement[1]).toBe(false)
  })

  it('resolves relative deal URLs against the site', () => {
    const c = buildOfferCatalog({ siteUrl: 'https://newchickentime.com', deals }) as any
    expect(c.itemListElement[0].url).toBe('https://newchickentime.com/order/deal/a')
  })

  it('returns null for an empty deal list so callers can skip the node', () => {
    expect(buildOfferCatalog({ siteUrl: 'https://newchickentime.com', deals: [] })).toBeNull()
  })
})

describe('buildMenuSchema', () => {
  const items = [
    { name: 'Zinger Burger', price: 6.5, description: 'Spicy', category: 'Burgers' },
    { name: 'Fries', price: 2.5, description: null, category: 'Sides' },
    { name: 'Sold out', price: 3, description: null, category: 'Sides', available: false },
  ]

  it('groups items by menu section', () => {
    const m = buildMenuSchema({ siteUrl: 'https://newchickentime.com', name: 'Menu', items }) as any
    expect(m['@type']).toBe('Menu')
    expect(m.hasMenuSection).toHaveLength(2)
    expect(m.hasMenuSection[0].name).toBe('Burgers')
  })

  it('excludes unavailable items', () => {
    const m = buildMenuSchema({ siteUrl: 'https://newchickentime.com', name: 'Menu', items }) as any
    const names = m.hasMenuSection.flatMap((s: any) => (s.hasMenuItem as any[]).map((i: any) => String(i.name)))
    expect(names).not.toContain('Sold out')
  })

  it('gives each item a price and currency', () => {
    const m = buildMenuSchema({ siteUrl: 'https://newchickentime.com', name: 'Menu', items }) as any
    const burger = m.hasMenuSection[0].hasMenuItem[0]
    expect(burger.offers.price).toBe('6.50')
    expect(burger.offers.priceCurrency).toBe('GBP')
  })

  it('returns null when no items are available', () => {
    expect(buildMenuSchema({
      siteUrl: 'https://newchickentime.com', name: 'Menu',
      items: [{ name: 'x', price: 1, description: null, category: 'c', available: false }],
    })).toBeNull()
  })
})

describe('buildFaqSchema', () => {
  it('maps pairs to Question/Answer nodes', () => {
    const f = buildFaqSchema([{ question: 'Do you deliver?', answer: 'Yes.' }]) as any
    expect(f['@type']).toBe('FAQPage')
    expect(f.mainEntity[0]).toEqual({
      '@type': 'Question',
      name: 'Do you deliver?',
      acceptedAnswer: { '@type': 'Answer', text: 'Yes.' },
    })
  })

  it('returns null for an empty list so nothing is emitted', () => {
    expect(buildFaqSchema([])).toBeNull()
    expect(buildFaqSchema([{ question: '', answer: '' }])).toBeNull()
  })
})

describe('buildBreadcrumbSchema', () => {
  it('numbers the trail from 1 and resolves absolute URLs', () => {
    const b = buildBreadcrumbSchema({
      siteUrl: 'https://newchickentime.com',
      trail: [{ name: 'Home', path: '/' }, { name: 'Deals', path: '/deals' }],
    }) as any
    expect(b['@type']).toBe('BreadcrumbList')
    expect(b.itemListElement[0].position).toBe(1)
    expect(b.itemListElement[1].item).toBe('https://newchickentime.com/deals')
  })
})

describe('combineGraph', () => {
  it('wraps nodes in a single @graph document', () => {
    const g = combineGraph([{ '@type': 'A' }, null, { '@type': 'B' }]) as any
    expect(g['@context']).toBe('https://schema.org')
    expect(g['@graph']).toHaveLength(2)
  })

  it('returns null when every node was skipped', () => {
    expect(combineGraph([null, null])).toBeNull()
  })
})

describe('schemaScript', () => {
  it('escapes a closing script tag so the JSON cannot break out', () => {
    const out = schemaScript({ name: '</script><img onerror=alert(1)>' })
    // Angle brackets are unicode-escaped, so no literal tag can form.
    expect(out).not.toContain('</script>')
    expect(out).not.toContain('<img')
    expect(out).toContain('\\u003c')
    expect(JSON.parse(out)).toEqual({ name: '</script><img onerror=alert(1)>' })
  })

  it('escapes the unicode line separators JSON allows', () => {
    const out = schemaScript({ name: '\u2028\u2029' })
    expect(out).not.toContain('\u2028')
  })
})

describe('buildRestaurantSchema: Part 2 fields', () => {
  it('emits areaServed places, logo and sameAs when configured', () => {
    const s = buildRestaurantSchema({
      ...RESTAURANT,
      logoUrl: '/logo.png',
      areaServed: ['Reigate', 'Redhill', 'RH2'],
      sameAs: ['https://www.instagram.com/chickentime'],
    }) as any
    expect(s.areaServed).toEqual([
      { '@type': 'Place', name: 'Reigate' },
      { '@type': 'Place', name: 'Redhill' },
      { '@type': 'Place', name: 'RH2' },
    ])
    expect(s.logo).toBe('https://newchickentime.com/logo.png')
    expect(s.sameAs).toEqual(['https://www.instagram.com/chickentime'])
    expect(s.hasMenu).toBe('https://newchickentime.com/order')
  })

  it('invents nothing when contact data is missing: no address, phone or hours', () => {
    const s = buildRestaurantSchema({ siteUrl: 'https://newchickentime.com', name: 'Chicken Time Reigate' }) as any
    expect(s.address).toBeUndefined()
    expect(s.telephone).toBeUndefined()
    expect(s.openingHoursSpecification).toBeUndefined()
    expect(s.areaServed).toBeUndefined()
    expect(JSON.stringify(s)).not.toMatch(/000 000|High Street|VAT/)
  })
})

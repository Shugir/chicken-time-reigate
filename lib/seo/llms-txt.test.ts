import { describe, expect, it } from 'vitest'
import { buildLlmsTxt, summariseMenu, type LlmsInput } from './llms-txt'
import type { BusinessHours } from '../store-status'

const day = (enabled: boolean) => ({ enabled, open: '11:00', close: '22:00' })
const hours = {
  monday: day(true), tuesday: day(true), wednesday: day(true), thursday: day(true),
  friday: day(true), saturday: day(true), sunday: day(false),
} as unknown as BusinessHours

const full: LlmsInput = {
  siteUrl: 'https://newchickentime.com',
  name: 'Chicken Time Reigate',
  summary: 'Fried chicken takeaway in Reigate.',
  address: '1 Test Road, Reigate',
  phone: '01737 123456',
  email: 'contact@newchickentime.com',
  hours,
  serviceAreas: ['Reigate', 'Redhill', 'RH2'],
  priceRange: '££',
  cuisines: ['Fried Chicken', 'Burgers'],
  categories: [{ name: 'Burgers', itemCount: 4, fromPrice: 5.5 }, { name: 'Empty', itemCount: 0, fromPrice: null }],
  deals: [{ name: 'Family Bucket', price: 19.99 }, { name: '20% off', price: null }],
  faqs: [{ question: 'Do you deliver?', answer: 'Yes,\n across Reigate.' }],
}

describe('buildLlmsTxt', () => {
  const txt = buildLlmsTxt(full)

  it('leads with the store name and summary', () => {
    expect(txt.startsWith('# Chicken Time Reigate\n\n> Fried chicken takeaway in Reigate.')).toBe(true)
  })

  it('includes the real contact facts, areas and price range', () => {
    expect(txt).toContain('- Address: 1 Test Road, Reigate')
    expect(txt).toContain('- Phone: 01737 123456')
    expect(txt).toContain('- Delivery and service areas: Reigate, Redhill, RH2')
    expect(txt).toContain('- Price range: ££')
  })

  it('lists every day of the opening hours, closed days included', () => {
    expect(txt).toContain('- Monday: 11:00–22:00')
    expect(txt).toContain('- Sunday: Closed')
  })

  it('marks an overnight close as the next day', () => {
    const late = { ...hours, friday: { enabled: true, open: '11:00', close: '01:00' } } as BusinessHours
    expect(buildLlmsTxt({ ...full, hours: late })).toContain('- Friday: 11:00–01:00 (next day)')
  })

  it('links Order, Deals and Contact absolutely', () => {
    expect(txt).toContain('[Order online](https://newchickentime.com/order)')
    expect(txt).toContain('[Deals](https://newchickentime.com/deals)')
    expect(txt).toContain('[Contact](https://newchickentime.com/contact)')
  })

  it('summarises menu categories and deals with live prices, skipping empty ones', () => {
    expect(txt).toContain('- Burgers: 4 items, from £5.50')
    expect(txt).not.toContain('Empty')
    expect(txt).toContain('- Family Bucket: £19.99')
    expect(txt).toContain('- 20% off\n')
  })

  it('renders FAQs on one line each', () => {
    expect(txt).toContain('### Do you deliver?\n\nYes, across Reigate.')
  })

  it('omits sections with no data instead of printing placeholders', () => {
    const bare = buildLlmsTxt({ ...full, summary: null, address: null, phone: null, email: null, hours: null, serviceAreas: [], priceRange: null, cuisines: [], categories: [], deals: [], faqs: [] })
    expect(bare).not.toMatch(/Address|Phone|Opening hours|## Menu|Current deals|Frequently/)
    expect(bare).toContain('[Order online]')
  })
})

describe('summariseMenu', () => {
  it('maps slugs to active category names, counts available items and takes the lowest price', () => {
    const out = summariseMenu([
      { category: 'sides', price: 2, available: true },
      { category: 'burgers', price: 6, available: true },
      { category: 'burgers', price: 5, available: true },
      { category: 'burgers', price: 1, available: false },
      { category: 'legacy', price: 3, available: true },
    ], [{ slug: 'burgers', name: 'Burgers & Wraps' }, { slug: 'sides', name: 'Fries & Sides' }, { slug: 'kids', name: 'Kids' }])
    expect(out).toEqual([
      { name: 'Burgers & Wraps', itemCount: 2, fromPrice: 5 },
      { name: 'Fries & Sides', itemCount: 1, fromPrice: 2 },
    ])
  })
})

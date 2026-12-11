import { describe, it, expect } from 'vitest'
import {
  buildFacts, parseSeoDraft, parseSeoDraftInput, parseSocialPost, parseSocialPostInput,
  seoDraftPrompt, socialPostPrompt, type MarketingFacts,
} from './marketing-prompts'

const facts: MarketingFacts = {
  name: 'Chicken Time Reigate',
  summary: 'Fried chicken takeaway in Reigate.',
  address: '1 High St, Reigate, RH2 9AA',
  phone: '01737 000000',
  hours: [{ label: 'Mon–Sun', time: '11:00–22:00' }],
  serviceAreas: ['Reigate', 'Redhill'],
  cuisines: ['Fried Chicken'],
  deals: [{ name: 'Family Bucket', price: 19.99, description: '10 pieces' }],
  menu: [{ name: 'Zinger Burger', price: 5.5, category: 'Burgers' }],
}

describe('buildFacts', () => {
  it('grounds the prompt in real prices, hours and phone', () => {
    const text = buildFacts(facts)
    expect(text).toContain('Family Bucket: £19.99')
    expect(text).toContain('Zinger Burger: £5.50 [Burgers]')
    expect(text).toContain('Opening hours: Mon–Sun 11:00–22:00')
    expect(text).toContain('Phone: 01737 000000')
  })
  it('omits blank facts instead of inventing them', () => {
    const text = buildFacts({ ...facts, phone: null, hours: [], address: null })
    expect(text).not.toMatch(/Phone|Opening hours|Address/)
  })
})

describe('socialPostPrompt', () => {
  it('features the chosen deal at its live price and forbids invented claims', () => {
    const { system, user } = socialPostPrompt(facts, { platform: 'x', tone: 'bold' }, facts.deals[0])
    expect(user).toContain('FEATURE THIS ITEM:\n- Family Bucket: £19.99')
    expect(user).toContain('280 characters')
    expect(system).toMatch(/Never invent or change prices/)
    expect(system).toMatch(/Never claim halal/)
  })
  it('asks TikTok for a 3-beat script', () => {
    expect(socialPostPrompt(facts, { platform: 'tiktok', tone: 'friendly' }, null).user).toContain('3-beat script')
  })
})

describe('parseSocialPostInput', () => {
  it('accepts a valid request and defaults the tone', () => {
    expect(parseSocialPostInput({ platform: 'instagram', dealId: 'abc-1' })).toEqual({
      ok: true, input: { platform: 'instagram', tone: 'friendly', dealId: 'abc-1', menuItemId: undefined, goal: undefined },
    })
  })
  it('rejects unknown platforms, tones and unsafe ids', () => {
    expect(parseSocialPostInput({ platform: 'myspace' }).ok).toBe(false)
    expect(parseSocialPostInput({ platform: 'x', tone: 'angry' }).ok).toBe(false)
    expect(parseSocialPostInput({ platform: 'x', dealId: '../etc' }).ok).toBe(false)
    expect(parseSocialPostInput(null).ok).toBe(false)
  })
})

describe('parseSocialPost', () => {
  it('normalises hashtags and keeps the hook only for short video', () => {
    const data = { headline: 'H', caption: 'C', hashtags: ['#Wings', 'fried chicken', ''], cta: 'Order', shortVideoHook: 'Hook' }
    expect(parseSocialPost(data, 'tiktok')).toEqual({ headline: 'H', caption: 'C', hashtags: ['#Wings', '#friedchicken'], cta: 'Order', shortVideoHook: 'Hook' })
    expect(parseSocialPost(data, 'facebook')).not.toHaveProperty('shortVideoHook')
    expect(parseSocialPost(data, 'whatsapp')?.hashtags).toEqual([])
  })
  it('returns null without a caption', () => {
    expect(parseSocialPost({ headline: 'H' }, 'x')).toBeNull()
  })
})

describe('SEO drafts', () => {
  it('validates the mode', () => {
    expect(parseSeoDraftInput({ mode: 'faqs' })).toEqual({ ok: true, mode: 'faqs' })
    expect(parseSeoDraftInput({ mode: 'save' }).ok).toBe(false)
  })
  it('grounds each prompt in the facts', () => {
    expect(seoDraftPrompt(facts, 'meta').user).toContain('Family Bucket: £19.99')
  })
  it('parses each mode and rejects empty replies', () => {
    expect(parseSeoDraft({ business_summary: ' S ' }, 'geo_summary')).toEqual({ mode: 'geo_summary', business_summary: 'S' })
    expect(parseSeoDraft({ faqs: [{ question: 'Q', answer: 'A' }, { question: 'no answer' }] }, 'faqs'))
      .toEqual({ mode: 'faqs', faqs: [{ question: 'Q', answer: 'A' }] })
    expect(parseSeoDraft({ home: { title: 'T', description: 'D' } }, 'meta')).toEqual({
      mode: 'meta', pages: { home: { title: 'T', description: 'D' }, deals: { title: '', description: '' }, menu: { title: '', description: '' } },
    })
    expect(parseSeoDraft({}, 'meta')).toBeNull()
    expect(parseSeoDraft({ faqs: 'x' }, 'faqs')).toBeNull()
  })
})

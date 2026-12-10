/**
 * /llms.txt: a plain markdown guide for AI assistants (GEO).
 *
 * Pure: the route and the visibility audit both feed it live data. A section
 * with no real data is left out rather than filled with a placeholder.
 */
import { DAYS, isOvernight, type BusinessHours } from '../store-status'
import type { FaqItem } from '../marketing-settings'

export interface LlmsMenuCategory {
  name:      string
  itemCount: number
  /** Lowest live price in the category, after any active price booster. */
  fromPrice: number | null
}

export interface LlmsDeal {
  name:  string
  price: number | null
}

export interface LlmsInput {
  siteUrl:      string
  name:         string
  summary:      string | null
  address:      string | null
  phone:        string | null
  email:        string | null
  hours:        BusinessHours | null
  serviceAreas: string[]
  priceRange:   string | null
  cuisines:     string[]
  categories:   LlmsMenuCategory[]
  deals:        LlmsDeal[]
  faqs:         FaqItem[]
}

const DAY_NAME: Record<string, string> = {
  monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday', thursday: 'Thursday',
  friday: 'Friday', saturday: 'Saturday', sunday: 'Sunday',
}

const gbp = (n: number) => `£${n.toFixed(2)}`

/** One line per day; null when no day is configured at all. */
export function formatHours(hours: BusinessHours | null): string[] | null {
  if (!hours || !DAYS.some((d) => hours[d])) return null
  return DAYS.map((d) => {
    const h = hours[d]
    if (!h?.enabled) return `- ${DAY_NAME[d]}: Closed`
    return `- ${DAY_NAME[d]}: ${h.open}–${h.close}${isOvernight(h) ? ' (next day)' : ''}`
  })
}

/** Collapses whitespace so admin text cannot break the markdown structure. */
const line = (s: string) => s.replace(/\s+/g, ' ').trim()

export function buildLlmsTxt(input: LlmsInput): string {
  const url = (path: string) => (path === '/' ? input.siteUrl : `${input.siteUrl}${path}`)
  const out: string[] = [`# ${line(input.name)}`, '']

  if (input.summary?.trim()) out.push(`> ${line(input.summary)}`, '')

  const facts: string[] = []
  if (input.cuisines.length) facts.push(`- Cuisine: ${input.cuisines.join(', ')}`)
  if (input.address?.trim()) facts.push(`- Address: ${line(input.address)}`)
  if (input.phone?.trim()) facts.push(`- Phone: ${line(input.phone)}`)
  if (input.email?.trim()) facts.push(`- Email: ${line(input.email)}`)
  if (input.serviceAreas.length) facts.push(`- Delivery and service areas: ${input.serviceAreas.join(', ')}`)
  if (input.priceRange?.trim()) facts.push(`- Price range: ${line(input.priceRange)}`)
  facts.push(`- Website: ${input.siteUrl}`)
  out.push('## Business details', '', ...facts, '')

  const hours = formatHours(input.hours)
  if (hours) out.push('## Opening hours', '', ...hours, '')

  out.push(
    '## Order and contact',
    '',
    `- [Order online](${url('/order')}): full menu for delivery or collection`,
    `- [Deals](${url('/deals')}): current meal deals and bundles`,
    `- [Contact](${url('/contact')}): address, phone, opening hours and FAQs`,
    '',
  )

  const categories = input.categories.filter((c) => c.itemCount > 0)
  if (categories.length) {
    out.push('## Menu', '')
    for (const c of categories) {
      const from = c.fromPrice != null ? `, from ${gbp(c.fromPrice)}` : ''
      out.push(`- ${line(c.name)}: ${c.itemCount} item${c.itemCount === 1 ? '' : 's'}${from}`)
    }
    out.push('')
  }

  if (input.deals.length) {
    out.push('## Current deals', '')
    for (const d of input.deals) out.push(`- ${line(d.name)}${d.price != null ? `: ${gbp(d.price)}` : ''}`)
    out.push('')
  }

  const faqs = input.faqs.filter((f) => f.question.trim() && f.answer.trim())
  if (faqs.length) {
    out.push('## Frequently asked questions', '')
    for (const f of faqs) out.push(`### ${line(f.question)}`, '', line(f.answer), '')
  }

  return `${out.join('\n').trimEnd()}\n`
}

/**
 * Groups live menu rows into category summaries. menu_items.category holds the
 * category slug; only slugs of active categories count, in the categories
 * table's order, so a retired or legacy slug never shows up.
 */
export function summariseMenu(
  items: Array<{ category: string | null; price: number; available: boolean }>,
  categories: Array<{ slug: string; name: string }>,
): LlmsMenuCategory[] {
  return categories
    .map(({ slug, name }) => {
      const live = items.filter((i) => i.available && i.category === slug)
      const prices = live.map((i) => i.price).filter((p) => Number.isFinite(p) && p > 0)
      return { name, itemCount: live.length, fromPrice: prices.length ? Math.min(...prices) : null }
    })
    .filter((c) => c.itemCount > 0)
}

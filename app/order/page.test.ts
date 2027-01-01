import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { ReactElement } from 'react'

const tables: Record<string, { data: unknown; error: { message: string } | null }> = {}

/** Answers select/eq/order from `tables`, applying eq so an is_active filter really filters. */
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (table: string) => {
      let { data } = tables[table]
      const { error } = tables[table]
      const query = {
        select: () => query,
        order: () => query,
        eq: (column: string, value: unknown) => {
          data = (data as Array<Record<string, unknown>> | null)?.filter((r) => r[column] === value) ?? null
          return query
        },
        then: (done: (r: unknown) => unknown) => Promise.resolve({ data, error }).then(done),
      }
      return query
    },
  },
}))
vi.mock('@/lib/pricing/price-booster-server', () => ({ loadActiveBooster: async () => null }))
vi.mock('@/lib/deal-tree-server', () => ({ getDealTree: async () => [] }))
vi.mock('@/lib/marketing-settings-server', () => ({ getMarketingSettings: async () => ({}) }))
vi.mock('@/lib/seo/page-seo', () => ({
  SITE_NAME: 'New Chicken Time',
  loadSeoContext: async () => ({ siteUrl: 'https://newchickentime.com', settings: {} }),
  pageMetadata: () => ({}),
}))
vi.mock('@/components/Menu/OrderPageClient', () => ({ default: () => null }))

import OrderPage from './page'

const item = (name: string, price: number, category: string, is_available = true) =>
  ({ id: name, name, price, description: null, image_url: null, category, is_available })

async function menuData(): Promise<string> {
  const page = await OrderPage() as ReactElement<{ children: Array<ReactElement<{ data?: unknown }>> }>
  return JSON.stringify(page.props.children[0].props.data ?? null)
}

beforeEach(() => {
  tables.categories = { error: null, data: [
    { slug: 'burgers', name: 'Burgers & Wraps', is_active: true },
    { slug: 'buckets', name: 'Buckets', is_active: false },
  ] }
  tables.menu_items = { error: null, data: [
    item('Mega Burger', 7.99, 'burgers'),
    item('Sold Out Burger', 6.99, 'burgers', false),
    item('Variety Buckets', 26.99, 'buckets'),
    item('Mac & Cheese', 3.99, 'sides'),
  ] }
})

describe('menu structured data on /order', () => {
  it('lists only items customers can see, at the current price', async () => {
    const data = await menuData()
    expect(data).toContain('"name":"Mega Burger"')
    expect(data).toContain('"price":"7.99"')
    expect(data).not.toContain('Variety Buckets')
    expect(data).not.toContain('Mac & Cheese')
    expect(data).not.toContain('Sold Out Burger')
  })

  it('still renders the page, without the data, when the menu cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    tables.menu_items = { data: null, error: { message: 'db down' } }
    expect(await menuData()).toBe('null')
  })
})

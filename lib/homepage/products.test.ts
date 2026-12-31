import { describe, expect, it } from 'vitest'
import { hiddenReason, MAX_CARDS, pickHomeProducts, validateProductChoice, type HomeCategory, type HomeItem, type ProductChoice } from './products'

const item = (id: string, category = 'burgers', over: Partial<HomeItem> = {}): HomeItem =>
  ({ id, name: id, description: null, price: '5.50', image_url: `https://img.test/${id}`, category, is_available: true, ...over })
const cat = (slug: string, is_active = true): HomeCategory => ({ id: `c-${slug}`, name: slug, slug, is_active })
const choice = (over: Partial<ProductChoice>): ProductChoice => ({ products_mode: 'auto', products: [], category_ids: [], ...over })
const chosen = (...ids: string[]) => choice({ products_mode: 'products', products: ids.map((id) => ({ id, badge: null })) })
const ids = (cards: { id: string }[]) => cards.map((c) => c.id)

const cats = [cat('burgers'), cat('sides'), cat('secret', false)]
const items = [item('b1'), item('b2'), item('b3', 'Burgers'), item('s1', 'sides'), item('x1', 'secret'), item('u1', 'unfiled')]

describe('pickHomeProducts', () => {
  it('shows the chosen products in the chosen order, with the real details and a link to the item', () => {
    const c = choice({ products_mode: 'products', products: [{ id: 's1', badge: 'HOT' }, { id: 'b1', badge: null }] })
    expect(pickHomeProducts(c, items, cats)).toEqual([
      { id: 's1', name: 's1', description: '', price: 5.5, image: 'https://img.test/s1', badge: 'HOT', href: '/order/customize/s1' },
      { id: 'b1', name: 'b1', description: '', price: 5.5, image: 'https://img.test/b1', badge: null, href: '/order/customize/b1' },
    ])
  })

  it('leaves out products that are sold out, deleted or not on the menu', () => {
    const menu = [...items, item('gone', 'burgers', { is_available: false })]
    expect(ids(pickHomeProducts(chosen('gone', 'deleted', 'x1', 'u1', 'b2'), menu, cats))).toEqual(['b2'])
  })

  it('takes turns between the chosen categories', () => {
    const c = choice({ products_mode: 'categories', category_ids: ['c-sides', 'c-burgers', 'c-secret'] })
    expect(ids(pickHomeProducts(c, items, cats))).toEqual(['b1', 's1', 'b2', 'b3'])
  })

  it('uses the menu when nothing is chosen or nothing chosen can be ordered', () => {
    const auto = ids(pickHomeProducts(choice({}), items, cats))
    expect(auto).toEqual(['b1', 's1', 'b2', 'b3'])
    expect(ids(pickHomeProducts(chosen('x1'), items, cats))).toEqual(auto)
    expect(ids(pickHomeProducts(choice({ products_mode: 'categories', category_ids: ['c-secret'] }), items, cats))).toEqual(auto)
  })

  it('keeps a chosen product without a photo, but picks ones with a photo by itself', () => {
    const menu = [item('plain', 'burgers', { image_url: '' }), item('b2')]
    expect(pickHomeProducts(chosen('plain'), menu, cats)[0].image).toBeNull()
    expect(ids(pickHomeProducts(choice({}), menu, cats))).toEqual(['b2'])
    expect(ids(pickHomeProducts(choice({}), [menu[0]], cats))).toEqual(['plain'])
  })

  it('stops at the most the row holds, and is empty only for an empty menu', () => {
    const many = Array.from({ length: 30 }, (_, i) => item(`m${i}`))
    expect(pickHomeProducts(choice({}), many, cats)).toHaveLength(MAX_CARDS)
    expect(pickHomeProducts(choice({}), [], cats)).toEqual([])
  })
})

it('hiddenReason says why staff do not see a product on the homepage', () => {
  expect(hiddenReason(item('a'), cats)).toBeNull()
  expect(hiddenReason(undefined, cats)).toMatch(/removed/i)
  expect(hiddenReason(item('a', 'burgers', { is_available: false }), cats)).toMatch(/sold out/i)
  expect(hiddenReason(item('a', 'secret'), cats)).toMatch(/not shown/i)
})

describe('validateProductChoice', () => {
  const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
  const body = (over: object) => ({ products_mode: 'products', products: [{ id: uuid(1), badge: 'HOT' }], category_ids: [], ...over })

  it('accepts a good choice and drops repeats and extra fields', () => {
    const r = validateProductChoice(body({ products: [{ id: uuid(1), badge: 'HOT', price: 0 }, { id: uuid(1) }, { id: uuid(2) }], other: 1 }))
    expect(r).toEqual({ ok: true, value: { products_mode: 'products', products: [{ id: uuid(1), badge: 'HOT' }, { id: uuid(2), badge: null }], category_ids: [] } })
    expect(validateProductChoice(body({ products_mode: 'auto', products: [] })).ok).toBe(true)
  })

  it.each([
    ['an unknown mode', { products_mode: 'all' }],
    ['no products', { products: [] }],
    ['no categories', { products_mode: 'categories' }],
    ['a bad id', { products: [{ id: 'x' }] }],
    ['an empty entry', { products: [null] }],
    ['a made-up badge', { products: [{ id: uuid(1), badge: 'FREE' }] }],
    ['a bad category', { category_ids: [5] }],
    ['a missing list', { category_ids: undefined }],
    ['too many products', { products: Array.from({ length: MAX_CARDS + 1 }, (_, i) => ({ id: uuid(i) })) }],
  ])('refuses %s', (_name, over) => {
    expect(validateProductChoice(body(over)).ok).toBe(false)
  })
})

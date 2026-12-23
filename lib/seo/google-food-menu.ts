/**
 * The menu in Google Business Profile's FoodMenus shape (My Business API v4), built
 * from the same storefront-priced rows as the Merchant feed. Pure.
 */
import { plainText, type FeedSource } from './merchant-feed'

interface MenuLabel { displayName: string; description?: string; languageCode: 'en' }

export interface FoodMenus {
  menus: Array<{
    labels: MenuLabel[]
    sourceUrl: string
    sections: Array<{
      labels: MenuLabel[]
      items: Array<{
        labels: MenuLabel[]
        attributes: { price: { currencyCode: 'GBP'; units: string; nanos: number } }
      }>
    }>
  }>
}

const label = (name: string, description = ''): MenuLabel => ({
  displayName: name.slice(0, 140),
  ...(description ? { description: description.slice(0, 1000) } : {}),
  languageCode: 'en',
})

/** google.type.Money: whole pounds as an int64 string, pence as billionths. */
function money(price: number) {
  const pence = Math.round(price * 100)
  return { currencyCode: 'GBP' as const, units: String(Math.floor(pence / 100)), nanos: (pence % 100) * 10_000_000 }
}

const comparable = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * One section per category, in the given order. Sold-out and unpriced items are left
 * out. Null when nothing is left: an update replaces the whole menu on Google, so an
 * empty one must never be sent.
 */
export function buildFoodMenus(sources: FeedSource[], categoryNames: string[], siteUrl: string): FoodMenus | null {
  const sections = [...new Set(categoryNames)].flatMap((category) => {
    const items = sources
      .filter((s) => s.category === category && s.available && s.price != null && Number.isFinite(s.price) && s.price > 0)
      .flatMap((s) => {
        const name = plainText(s.name)
        if (!name) return []
        const description = plainText(s.description)
        return [{
          labels: [label(name, comparable(description) === comparable(name) ? '' : description)],
          attributes: { price: money(s.price!) },
        }]
      })
    const name = plainText(category)
    return name && items.length > 0 ? [{ labels: [label(name)], items }] : []
  })
  if (sections.length === 0) return null
  return { menus: [{ labels: [label('Menu')], sourceUrl: `${siteUrl.replace(/\/+$/, '')}/order`, sections }] }
}

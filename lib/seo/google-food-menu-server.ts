/**
 * Pushes the live menu to the Google Business Profile. Off until all four
 * GOOGLE_BUSINESS_* variables are set, so local and preview never touch Google.
 */
import { after } from 'next/server'
import { buildFoodMenus } from './google-food-menu'
import { loadMenuSources } from './merchant-feed-server'
import { getSiteUrl } from './site-config'

const TIMEOUT_MS = 15_000

export type SyncResult = { status: 'off' | 'empty' } | { status: 'synced'; items: number }

function config() {
  const clientId = process.env.GOOGLE_BUSINESS_CLIENT_ID
  const clientSecret = process.env.GOOGLE_BUSINESS_CLIENT_SECRET
  const refreshToken = process.env.GOOGLE_BUSINESS_REFRESH_TOKEN
  /** accounts/{accountId}/locations/{locationId} */
  const location = process.env.GOOGLE_BUSINESS_LOCATION
  if (!clientId || !clientSecret || !refreshToken || !location) return null
  if (!/^accounts\/\d+\/locations\/\d+$/.test(location)) {
    throw new Error('GOOGLE_BUSINESS_LOCATION must look like accounts/123/locations/456')
  }
  return { clientId, clientSecret, refreshToken, location }
}

async function send(step: string, url: string, init: RequestInit): Promise<Record<string, unknown>> {
  const res = await fetch(url, { ...init, cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) })
  const text = await res.text()
  if (!res.ok) throw new Error(`Google ${step} failed (${res.status}): ${text.slice(0, 500)}`)
  return JSON.parse(text || '{}')
}

/** Replaces the profile's own menu with the live one. Throws when Google refuses it. */
export async function syncGoogleMenu(): Promise<SyncResult> {
  const c = config()
  if (!c) return { status: 'off' }

  const { items, categoryNames } = await loadMenuSources()
  const body = buildFoodMenus(items, categoryNames, getSiteUrl())
  if (!body) return { status: 'empty' }

  const { access_token } = await send('sign-in', 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      client_id: c.clientId,
      client_secret: c.clientSecret,
      refresh_token: c.refreshToken,
      grant_type: 'refresh_token',
    }),
  })
  await send('menu update', `https://mybusiness.googleapis.com/v4/${c.location}/foodMenus`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: `${c.location}/foodMenus`, ...body }),
  })
  return { status: 'synced', items: body.menus[0].sections.reduce((n, s) => n + s.items.length, 0) }
}

/**
 * Call after a menu, category or Price Booster save. Never delays or fails the save.
 * ponytail: one push per save and no queue; the daily cron repairs a failed or
 * out-of-order push. Add a debounce if bulk edits hit Google's 10 edits a minute.
 */
export function syncGoogleMenuAfterSave(): void {
  if (!process.env.GOOGLE_BUSINESS_REFRESH_TOKEN) return
  after(() => syncGoogleMenu().catch((err) => console.error('Google menu sync failed', err)))
}

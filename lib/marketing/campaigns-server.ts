/**
 * Server-side reads and writes for marketing_campaigns (service role) and the
 * campaign image bucket. Admin routes call these only after requireMarketing().
 */
import { randomUUID } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { isDealLive } from '@/lib/deal-engine'
import { boostDeal, boostMenuRow } from '@/lib/pricing/price-booster'
import { loadActiveBooster } from '@/lib/pricing/price-booster-server'
import { campaignSlug, isCampaignSlug, isUuid, toCampaignRow, type CampaignRow, type CampaignTarget, type CampaignWrite } from './campaigns'

const TABLE = 'marketing_campaigns'
export const CAMPAIGN_BUCKET = 'brand'
export const CAMPAIGN_FOLDER = 'marketing-campaigns'

type Result<T> = { ok: true; data: T } | { ok: false; status: number; error: string }

export async function listCampaigns(): Promise<Result<CampaignRow[]>> {
  const { data, error } = await supabaseAdmin.from(TABLE).select('*').order('created_at', { ascending: false }).limit(200)
  if (error) return { ok: false, status: 500, error: error.message }
  return { ok: true, data: (data ?? []).map((r) => toCampaignRow(r as Record<string, unknown>)) }
}

/** Public read for /c/<slug>. Null for an unknown or malformed slug, or on any error. */
export async function getCampaignBySlug(slug: string): Promise<CampaignRow | null> {
  if (!isCampaignSlug(slug)) return null
  try {
    const { data, error } = await supabaseAdmin.from(TABLE).select('*').eq('slug', slug).maybeSingle()
    return error || !data ? null : toCampaignRow(data as Record<string, unknown>)
  } catch {
    return null
  }
}

const UNIQUE_VIOLATION = '23505'

/** Inserts with a fresh random slug, retrying the rare collision. */
export async function createCampaign(input: CampaignWrite): Promise<Result<CampaignRow>> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data, error } = await supabaseAdmin.from(TABLE)
      .insert({ ...input, slug: campaignSlug(input.name) })
      .select('*').single()
    if (!error && data) return { ok: true, data: toCampaignRow(data as Record<string, unknown>) }
    if (error?.code !== UNIQUE_VIOLATION) return { ok: false, status: 500, error: error?.message ?? 'Could not save the campaign' }
  }
  return { ok: false, status: 500, error: 'Could not create a unique link. Try again.' }
}

export async function updateCampaign(id: string, patch: Partial<CampaignWrite>): Promise<Result<CampaignRow>> {
  if (!isUuid(id)) return { ok: false, status: 404, error: 'Campaign not found' }
  const { data, error } = await supabaseAdmin.from(TABLE).update(patch).eq('id', id).select('*').maybeSingle()
  if (error) return { ok: false, status: 500, error: error.message }
  if (!data) return { ok: false, status: 404, error: 'Campaign not found' }
  return { ok: true, data: toCampaignRow(data as Record<string, unknown>) }
}

export async function deleteCampaign(id: string): Promise<Result<null>> {
  if (!isUuid(id)) return { ok: false, status: 404, error: 'Campaign not found' }
  const { data, error } = await supabaseAdmin.from(TABLE).delete().eq('id', id).select('id')
  if (error) return { ok: false, status: 500, error: error.message }
  if (!data?.length) return { ok: false, status: 404, error: 'Campaign not found' }
  return { ok: true, data: null }
}

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

/**
 * Stores an image under a never-reused name (`Date.now()-uuid.ext`) so every upload or
 * generation gets its own URL: no browser, CDN or crawler can serve an older picture for it.
 */
export async function uploadCampaignImage(bytes: Uint8Array | Blob, contentType: string): Promise<Result<string>> {
  const ext = EXT[contentType] ?? 'png'
  const path = `${CAMPAIGN_FOLDER}/${Date.now()}-${randomUUID()}.${ext}`
  const { error } = await supabaseAdmin.storage.from(CAMPAIGN_BUCKET)
    .upload(path, bytes, { contentType, upsert: false, cacheControl: '31536000' })
  if (error) return { ok: false, status: 502, error: 'The image could not be stored. Try again.' }
  const { data } = supabaseAdmin.storage.from(CAMPAIGN_BUCKET).getPublicUrl(path)
  return { ok: true, data: data.publicUrl }
}

const httpsOrNull = (v: unknown) => (typeof v === 'string' && v.startsWith('https://') ? v : null)
const price = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))

/** Live deals and available menu items with their real photo and storefront (Price Booster) price. */
export async function getCampaignTargets(): Promise<{ deals: CampaignTarget[]; menuItems: CampaignTarget[] }> {
  try {
    const [deals, items, booster] = await Promise.all([
      supabaseAdmin.from('deals')
        .select('id, name, price, image_url, is_active, available_from, available_until')
        .eq('is_active', true).order('created_at', { ascending: false }),
      supabaseAdmin.from('menu_items').select('id, name, price, image_url, category, is_available').eq('is_available', true),
      loadActiveBooster(),
    ])
    const now = new Date()
    return {
      deals: (deals.data ?? [])
        .filter((d) => isUuid(String(d.id)) && isDealLive(d))
        .map((d) => boostDeal(d, booster, now))
        .map((d) => ({ id: String(d.id), name: String(d.name), price: price(d.price), imageUrl: httpsOrNull(d.image_url) })),
      menuItems: (items.data ?? [])
        .filter((r) => isUuid(String(r.id)))
        .map((r) => boostMenuRow(r, booster, now))
        .map((r) => ({ id: String(r.id), name: String(r.name), price: price(r.price), imageUrl: httpsOrNull(r.image_url) }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    }
  } catch {
    return { deals: [], menuItems: [] }
  }
}

/** A deal's own photo, for the /c/<slug> fallback image. */
export async function getDealImage(dealId: string | null): Promise<string | null> {
  if (!isUuid(dealId)) return null
  try {
    const { data } = await supabaseAdmin.from('deals').select('image_url').eq('id', dealId).maybeSingle()
    return httpsOrNull(data?.image_url)
  } catch {
    return null
  }
}

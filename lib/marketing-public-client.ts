'use client'

/**
 * One shared read of `GET /api/marketing/public` per document, like
 * lib/store-settings-client.ts: the footer, contact page and floating WhatsApp
 * button share a single in-flight request. Resolves to the empty shape on any
 * failure so the storefront degrades silently.
 */
// Type-only: lib/marketing/public.ts pulls the QR library in through campaign.ts.
import type { PublicMarketing } from '@/lib/marketing/public'

const EMPTY_PUBLIC_MARKETING: PublicMarketing = {
  socials: [], whatsapp: null, tracking: { ga4: null, gtm: null, metaPixel: null, tiktokPixel: null },
}

let cached: Promise<PublicMarketing> | null = null

async function load(): Promise<PublicMarketing> {
  try {
    const res = await fetch('/api/marketing/public')
    if (!res.ok) return EMPTY_PUBLIC_MARKETING
    const body = (await res.json()) as PublicMarketing
    return Array.isArray(body?.socials) ? body : EMPTY_PUBLIC_MARKETING
  } catch {
    return EMPTY_PUBLIC_MARKETING
  }
}

export function getPublicMarketing(): Promise<PublicMarketing> {
  return (cached ??= load())
}

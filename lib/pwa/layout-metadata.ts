/**
 * Per-app layout metadata (manifest link, iOS web-app tags, Apple touch icon) with the
 * live logo version. Same 5-minute cache and tag as the root layout's store read, so a
 * Store Settings save that revalidates `marketing-settings` refreshes these too.
 */
import type { Metadata } from 'next'
import { unstable_cache } from 'next/cache'
import { pwaMetadata, type PwaAppKey } from './apps'
import { readStoreLogo } from './manifest-server'

const cachedLogo = unstable_cache(readStoreLogo, ['pwa-store-logo'], { revalidate: 300, tags: ['marketing-settings'] })

export async function pwaLayoutMetadata(app: PwaAppKey): Promise<Metadata> {
  return pwaMetadata(app, await cachedLogo())
}

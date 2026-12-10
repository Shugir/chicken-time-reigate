'use client'

import { useEffect, useState } from 'react'
import { getPublicMarketing } from '@/lib/marketing-public-client'
import { hasAnyTracking, type TrackingConfig } from '@/lib/seo/analytics'
import { ConsentGate } from '@/components/seo/ConsentGate'
import { PixelEventListeners } from './PixelEventListeners'

/**
 * Cookie bar, consent-gated pixels and their event listeners, for public pages
 * only (mounted from SiteChrome's storefront branch). Renders nothing until the
 * public marketing read returns at least one valid tracking ID, so a failed
 * read or an unconfigured site shows no banner and loads no script.
 */
export function MarketingChrome() {
  const [config, setConfig] = useState<TrackingConfig | null>(null)

  useEffect(() => {
    let alive = true
    getPublicMarketing().then(({ tracking }) => {
      if (!alive) return
      const next: TrackingConfig = {
        ga4_measurement_id: tracking.ga4,
        gtm_container_id:   tracking.gtm,
        meta_pixel_id:      tracking.metaPixel,
        tiktok_pixel_id:    tracking.tiktokPixel,
      }
      setConfig(hasAnyTracking(next) ? next : null)
    })
    return () => { alive = false }
  }, [])

  if (!config) return null

  return (
    <>
      <ConsentGate config={config} enabled />
      <PixelEventListeners />
    </>
  )
}

'use client'

import { useEffect, useState } from 'react'
import { getStoreSettings, resetStoreSettingsCache } from '@/lib/store-settings-client'
import { customBrandLogo } from '@/lib/brand-logo'

/** Fired after /admin/settings saves a new logo, so chrome on the same page refreshes. */
export const BRAND_LOGO_CHANGED_EVENT = 'brand-logo-changed'

export function announceBrandLogoChange() {
  resetStoreSettingsCache()
  window.dispatchEvent(new Event(BRAND_LOGO_CHANGED_EVENT))
}

/** The saved `store_settings.logo_url`, or null until loaded / when none is set. */
export function useBrandLogo(): string | null {
  const [logoUrl, setLogoUrl] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const read = () => getStoreSettings().then((s) => { if (active) setLogoUrl(customBrandLogo(s?.logo_url)) })
    read()
    window.addEventListener(BRAND_LOGO_CHANGED_EVENT, read)
    return () => { active = false; window.removeEventListener(BRAND_LOGO_CHANGED_EVENT, read) }
  }, [])

  return logoUrl
}

'use client'

import { useEffect, useState } from 'react'
import { getStoreSettings, type StoreSettingsSnapshot } from './store-settings-client'
import { vatDisplay, type VatDisplay } from './vat'

/** The store's public settings (shared, cached read), or null until loaded / on failure. */
export function useStoreSnapshot(): StoreSettingsSnapshot | null {
  const [snapshot, setSnapshot] = useState<StoreSettingsSnapshot | null>(null)
  useEffect(() => {
    let live = true
    getStoreSettings().then((s) => { if (live) setSnapshot(s) })
    return () => { live = false }
  }, [])
  return snapshot
}

/** The store's VAT display settings, or null (hidden) until loaded or when switched off. */
export function useVatDisplay(): VatDisplay | null {
  return vatDisplay(useStoreSnapshot())
}

/** A trimmed contact value, or null when blank: callers omit the line rather than print a placeholder. */
export const contactValue = (v: string | null | undefined) => v?.trim() || null

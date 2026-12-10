'use client'

import { useEffect, useState } from 'react'
import { getStoreSettings } from './store-settings-client'
import { vatDisplay, type VatDisplay } from './vat'

/** The store's VAT display settings, or null (hidden) until loaded or when switched off. */
export function useVatDisplay(): VatDisplay | null {
  const [vat, setVat] = useState<VatDisplay | null>(null)
  useEffect(() => {
    let live = true
    getStoreSettings().then((s) => { if (live) setVat(vatDisplay(s)) })
    return () => { live = false }
  }, [])
  return vat
}

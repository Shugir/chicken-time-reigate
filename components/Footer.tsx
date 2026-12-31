'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { NewsletterForm } from './NewsletterForm'
import { getStoreSettings } from '@/lib/store-settings-client'
import { getPublicMarketing } from '@/lib/marketing-public-client'
import { SocialLinks } from '@/components/marketing/SocialLinks'
import { resetCookieConsent } from '@/components/seo/CookieConsent'
import type { PublicSocialLink } from '@/lib/marketing/public'
import { groupHours, type BusinessHours } from '@/lib/store-status'
import { brandLogo, DEFAULT_BRAND_WORDMARK } from '@/lib/brand-logo'
import { useBrandLogo } from '@/lib/use-brand-logo'
import { InstallAppControl } from '@/components/pwa/InstallAppControl'
import { COMPANY_DISCLOSURE } from '@/lib/company'

const QUICK_LINKS = [
  { label: 'Home',     href: '/' },
  { label: 'Deals',    href: '/deals' },
  { label: 'Menu',     href: '/order' },
  { label: 'About',    href: '/about' },
  { label: 'Contact',  href: '/contact' },
]

interface StoreSettings {
  contact_email:  string | null
  contact_phone:  string | null
  store_address:  string | null
  business_hours: BusinessHours | null
}

export function Footer() {
  const [settings, setSettings] = useState<StoreSettings | null>(null)
  const [socials, setSocials] = useState<PublicSocialLink[]>([])
  // The banner only exists while a tracking ID is set, so only then offer to reopen it.
  const [hasTracking, setHasTracking] = useState(false)
  const logoUrl = useBrandLogo()

  useEffect(() => {
    getStoreSettings()
      .then(d => { if (d) setSettings(d as unknown as StoreSettings) })
      .catch(() => {})
    getPublicMarketing().then(m => {
      setSocials(m.socials)
      setHasTracking(Object.values(m.tracking).some(Boolean))
    })
  }, [])

  const address   = settings?.store_address?.trim() || null
  const phone     = settings?.contact_phone
  const email     = settings?.contact_email
  const hoursRows = groupHours(settings?.business_hours)

  return (
    <footer className="bg-brand-dark text-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10">

        {/* Brand */}
        <div className="space-y-4">
          <Link href="/" className="flex items-center">
            <Image src={brandLogo(logoUrl, DEFAULT_BRAND_WORDMARK)} alt="New Chicken Time" width={960} height={200} className="w-full max-w-[280px] h-auto" unoptimized={!!logoUrl} />
          </Link>
          <p className="text-sm text-white/60 leading-relaxed max-w-[220px]">
            Fresh, crispy chicken made to order. Proudly serving Reigate since 2018.
          </p>
          {address && <p className="text-xs text-white/40">📍 {address}</p>}
          {phone && <p className="text-xs text-white/40">📞 {phone}</p>}
          {email && <p className="text-xs text-white/40">✉ {email}</p>}
          <SocialLinks socials={socials} className="pt-1" />
        </div>

        {/* Quick links */}
        <div className="space-y-4">
          <h3 className="font-heading font-bold text-sm uppercase tracking-widest text-white/50">Quick Links</h3>
          <ul className="space-y-2">
            {QUICK_LINKS.map(({ label, href }) => (
              <li key={href}>
                <Link href={href} className="text-sm text-white/70 hover:text-white transition-colors">{label}</Link>
              </li>
            ))}
          </ul>
        </div>

        {/* Hours: omitted until store settings has any open day */}
        {hoursRows.length > 0 && (
          <div className="space-y-4">
            <h3 className="font-heading font-bold text-sm uppercase tracking-widest text-white/50">Opening Hours</h3>
            <ul className="space-y-2">
              {hoursRows.map(({ label, time }) => (
                <li key={label} className="flex justify-between gap-4 text-sm">
                  <span className="text-white/60">{label}</span>
                  <span className="text-white font-semibold tabular-nums">{time}</span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-white/40 pt-1">Last orders 30 min before close</p>
          </div>
        )}

        {/* Newsletter */}
        <div className="space-y-4">
          <h3 className="font-heading font-bold text-sm uppercase tracking-widest text-white/50">Stay in the Loop</h3>
          <p className="text-sm text-white/60 leading-relaxed">New deals, limited drops, and crispy news straight to your inbox.</p>
          <NewsletterForm />
        </div>
      </div>

      <div className="border-t border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-white/35">
          <p suppressHydrationWarning>© {new Date().getFullYear()} New Chicken Time. All rights reserved.</p>
          <div className="flex flex-wrap items-center justify-center gap-x-5">
            <Link href="/privacy"   className="hover:text-white/60 transition-colors">Privacy</Link>
            <Link href="/terms"     className="hover:text-white/60 transition-colors">Terms</Link>
            <Link href="/refund-policy" className="hover:text-white/60 transition-colors">Refund Policy</Link>
            <Link href="/allergens" className="hover:text-white/60 transition-colors">Allergens</Link>
            <InstallAppControl appName="New Chicken Time" variant="link" />
            {hasTracking && (
              <button
                type="button"
                onClick={resetCookieConsent}
                className="min-h-11 rounded px-1 -mx-1 hover:text-white/60 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
              >
                Cookie settings
              </button>
            )}
          </div>
        </div>
        <p className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-40 sm:pb-24 text-center text-xs leading-relaxed text-white/60 sm:text-left">{COMPANY_DISCLOSURE}</p>
      </div>
    </footer>
  )
}

'use client'

import { usePathname } from 'next/navigation'
import { SiteHeader } from '@/components/SiteHeader'
import { StoreStatusBanner } from '@/components/StoreStatusBanner'
import { MaintenanceBanner } from '@/components/MaintenanceBanner'
import { FulfillmentBar } from '@/components/fulfillment/FulfillmentSwitch'
import { Footer } from '@/components/Footer'
import { FloatingWhatsApp } from '@/components/marketing/FloatingWhatsApp'
import { MarketingChrome } from '@/components/marketing/MarketingChrome'
import { VisitBeacon } from '@/components/marketing/VisitBeacon'
import { VoucherBootstrap } from '@/components/vouchers/VoucherBootstrap'
import { InstallAppPrompt } from '@/components/pwa/InstallAppPrompt'

const BACK_OFFICE_PREFIXES = ['/admin', '/kitchen', '/driver', '/ops']

// The maintenance page is a closed shop's whole storefront: the header and footer both
// read settings and offer routes that are not reachable while it is showing.
// /unsubscribe has a signed link in its address, which analytics must not pick up.
// /preview is shown to staff inside the admin, so it must not count as a visit.
const STANDALONE_PREFIXES = ['/maintenance', '/unsubscribe', '/preview']

// Where customers choose food. Checkout has the choice in its own form.
const ORDERING_PREFIXES = ['/order', '/deals']

function matches(pathname: string | null, prefixes: string[]) {
  return prefixes.some((p) => pathname === p || pathname?.startsWith(`${p}/`))
}

export function SiteChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()

  if (matches(pathname, BACK_OFFICE_PREFIXES)) {
    return <main className="flex-1 min-h-[60vh]">{children}</main>
  }

  if (matches(pathname, STANDALONE_PREFIXES)) {
    return <main className="flex-1">{children}</main>
  }

  return (
    <>
      <VoucherBootstrap />
      <MaintenanceBanner />
      <StoreStatusBanner />
      <SiteHeader />
      {matches(pathname, ORDERING_PREFIXES) && <FulfillmentBar />}
      <InstallAppPrompt />
      <main className="flex-1 min-h-[60vh]">{children}</main>
      <Footer />
      <FloatingWhatsApp />
      <MarketingChrome />
      <VisitBeacon />
    </>
  )
}

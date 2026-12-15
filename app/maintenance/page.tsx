import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { ChefHat, Clock, LogIn, MapPin, Phone, Wrench } from 'lucide-react'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { DEFAULT_MAINTENANCE_MESSAGE } from '@/lib/maintenance/gate'
import { brandLogo, customBrandLogo } from '@/lib/brand-logo'

// The message and ETA are edited in /admin/settings and must show up on the next visit,
// so this page is never cached — matching the gate's no-store rewrite.
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Under Maintenance | Chicken Time Reigate',
  robots: { index: false, follow: false },
}


/**
 * Contact details come from the same singleton row the header and footer read, so a
 * customer stranded here sees the same phone number as everywhere else. A failed read
 * falls back to the published Reigate details rather than showing an empty card.
 */
async function getContact() {
  const { data } = await supabaseAdmin
    .from('store_settings')
    .select('contact_phone, store_address, maintenance_message, maintenance_eta, logo_url')
    .eq('id', 1)
    .maybeSingle()

  const message = data?.maintenance_message?.trim()
  const eta = data?.maintenance_eta?.trim()

  return {
    message: message || DEFAULT_MAINTENANCE_MESSAGE,
    eta: eta || null,
    address: data?.store_address?.trim() || null,
    phone: data?.contact_phone?.trim() || null,
    logoUrl: customBrandLogo(data?.logo_url),
  }
}

export default async function MaintenancePage() {
  const { message, eta, address, phone, logoUrl } = await getContact()

  return (
    <div className="min-h-screen bg-[#0f0d0d] text-white flex flex-col">
      <div className="flex-1 flex items-center justify-center px-4 py-10 sm:px-6 sm:py-16">
        <div className="w-full max-w-lg">

          <div className="flex justify-center">
            <Image
              src={brandLogo(logoUrl)}
              alt="Chicken Time Reigate"
              unoptimized={!!logoUrl}
              width={700}
              height={150}
              className="h-14 w-auto sm:h-16"
              priority
            />
          </div>

          <div className="mt-8 sm:mt-10 rounded-2xl border border-white/10 bg-[#171515] p-6 sm:p-8 text-center shadow-2xl shadow-black/40">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-brand-red flex items-center justify-center">
              <Wrench size={26} className="text-white" aria-hidden="true" />
            </div>

            <h1 className="mt-5 text-2xl sm:text-3xl font-black tracking-tight leading-tight">
              We&apos;ll be right back
            </h1>

            <p className="mt-3 text-sm sm:text-base text-white/60 leading-relaxed [overflow-wrap:anywhere]">
              {message}
            </p>

            {eta && (
              <p className="mt-5 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs sm:text-sm font-semibold text-white/80">
                <Clock size={14} className="text-brand-red" aria-hidden="true" />
                <span className="[overflow-wrap:anywhere]">{eta}</span>
              </p>
            )}
          </div>

          <div className="mt-6 rounded-2xl border border-white/10 bg-[#171515] p-5 sm:p-6">
            <div className="flex items-center gap-2 text-white/80">
              <ChefHat size={16} className="text-brand-red" aria-hidden="true" />
              <h2 className="text-sm font-bold">Need to reach us?</h2>
            </div>
            <p className="mt-2 text-xs sm:text-sm text-white/50 leading-relaxed">
              Our team is still here for questions about an existing order.
            </p>

            <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
              {phone && <a
                href={`tel:${phone.replace(/\s+/g, '')}`}
                className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 min-h-11 text-sm text-white/80 hover:border-white/20 hover:bg-white/[0.06] transition-colors"
              >
                <Phone size={15} className="text-brand-red shrink-0" aria-hidden="true" />
                <span className="font-mono tabular-nums truncate">{phone}</span>
              </a>}
              {address && <div className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 min-h-11 text-sm text-white/80">
                <MapPin size={15} className="text-brand-red shrink-0" aria-hidden="true" />
                <span className="leading-snug">{address}</span>
              </div>}
            </div>
          </div>

          <div className="mt-8 text-center">
            <Link
              href="/sign-in"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/30 hover:text-white/70 transition-colors py-2"
            >
              <LogIn size={13} aria-hidden="true" />
              Staff sign in
            </Link>
          </div>
        </div>
      </div>
    </div>
  )
}

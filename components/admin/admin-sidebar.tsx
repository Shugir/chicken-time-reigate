'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { usePathname } from 'next/navigation'
import {
  LayoutDashboard, UtensilsCrossed, Settings, MapPin, Tag,
  Truck, Shield, ExternalLink, Layers, TrendingUp, Users, Star, Trophy, Radio, ReceiptText,
  Megaphone, Ticket, Gauge, Undo2, ChartPie, ChartLine, Wallet, Blocks, Search, Sparkles,
  Menu, X, ChefHat, ClipboardList, Contact, House,
} from 'lucide-react'
import SignOutButton from './sign-out-button'
import { InstallAppControl } from '@/components/pwa/InstallAppControl'
import { PushToggleButton } from '@/components/pwa/PushToggleButton'
import { usePermissions } from './permissions-provider'
import { brandLogo, DEFAULT_BRAND_MARK } from '@/lib/brand-logo'
import { useBrandLogo } from '@/lib/use-brand-logo'

/** Each item needs the same permission as the page it opens. Numbered 01 to 11 in this order. */
export const NAV_GROUPS = [
  {
    label: 'Overview',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, href: '/admin/dashboard', permission: 'Dashboard' },
      { id: 'analytics', label: 'Analytics', icon: TrendingUp, href: '/admin/analytics', permission: 'Analytics' },
    ],
  },
  {
    label: 'Catalogue',
    items: [
      { id: 'menu', label: 'Menu Manager', icon: UtensilsCrossed, href: '/admin', permission: 'MenuManager' },
      { id: 'categories', label: 'Categories', icon: Layers, href: '/admin/categories', permission: 'Categories' },
      { id: 'deals', label: 'Deals', icon: Tag, href: '/admin/deals', permission: 'Deals' },
    ],
  },
  {
    label: 'Promotions',
    items: [
      { id: 'promotions', label: 'Promotions', icon: Tag, href: '/admin/promotions', permission: 'Promotions' },
      { id: 'vouchers', label: 'Vouchers', icon: Ticket, href: '/admin/vouchers', permission: 'Vouchers' },
      { id: 'booster', label: 'Price Booster', icon: Gauge, href: '/admin/price-booster', permission: 'PriceBooster' },
    ],
  },
  {
    label: 'Order Management',
    items: [
      { id: 'orders', label: 'Orders', icon: ClipboardList, href: '/admin/orders', permission: 'Orders' },
      { id: 'kitchen', label: 'Kitchen Display', icon: ChefHat, href: '/ops?view=kitchen', permission: 'Kitchen' },
      { id: 'dispatch', label: 'Live Dispatch', icon: Radio, href: '/ops?view=dispatch', permission: 'Fleet' },
      { id: 'receipts', label: 'Receipts', icon: ReceiptText, href: '/admin/receipts', permission: 'Receipts' },
      { id: 'refunds', label: 'Refunds', icon: Undo2, href: '/admin/refunds', permission: 'Refunds' },
    ],
  },
  {
    label: 'Delivery & Logistics',
    items: [
      { id: 'drivers', label: 'Fleet & Drivers', icon: Truck, href: '/admin/drivers', permission: 'Fleet' },
      { id: 'delivery', label: 'Delivery Zones', icon: MapPin, href: '/admin/delivery', permission: 'DeliveryZones' },
    ],
  },
  {
    label: 'Customers & Loyalty',
    items: [
      { id: 'customers', label: 'Customers', icon: Contact, href: '/admin/customers', permission: 'Customers' },
      { id: 'loyalty', label: 'Loyalty Points', icon: Star, href: '/admin/loyalty', permission: 'Loyalty' },
      { id: 'tiers', label: 'Loyalty Tiers', icon: Trophy, href: '/admin/loyalty/tiers', permission: 'Loyalty' },
    ],
  },
  {
    label: 'Reporting',
    items: [
      { id: 'reports', label: 'Reports Hub', icon: ChartPie, href: '/admin/reports', permission: 'Reports' },
      { id: 'expenses', label: 'Expenses', icon: Wallet, href: '/admin/reports/expenses', permission: 'Reports' },
      { id: 'builder', label: 'Report Builder', icon: Blocks, href: '/admin/reports/builder', permission: 'Reports' },
    ],
  },
  {
    label: 'Marketing & Growth',
    items: [
      { id: 'marketing-overview', label: 'Marketing Overview', icon: ChartLine, href: '/admin/marketing/overview', permission: 'Marketing' },
      { id: 'marketing', label: 'Social & Tracking', icon: Megaphone, href: '/admin/marketing', permission: 'Marketing' },
      { id: 'seo', label: 'SEO, AEO & GEO', icon: Search, href: '/admin/marketing/seo', permission: 'Marketing' },
      { id: 'visibility', label: 'AI Visibility Check', icon: Sparkles, href: '/admin/marketing/visibility', permission: 'Marketing' },
    ],
  },
  {
    label: 'User & Settings',
    items: [
      { id: 'staff', label: 'User Control', icon: Shield, href: '/admin/staff', permission: 'UserControl' },
      { id: 'users', label: 'Auth Users', icon: Users, href: '/admin/users', permission: 'UserControl' },
    ],
  },
  {
    label: 'System Configuration',
    items: [
      { id: 'settings', label: 'Store Settings', icon: Settings, href: '/admin/settings', permission: 'StoreSettings' },
    ],
  },
  {
    label: 'Design Page',
    items: [
      { id: 'homepage', label: 'HomePage', icon: House, href: '/admin/design/homepage', permission: 'DesignPage' },
    ],
  },
]

/** /ops is a separate full-screen app with no way back to the console, so it opens in its own
 *  tab. The installed CT Admin app hides these links: that work belongs to CT Kitchen. */
const opensOwnTab = (href: string) => href.startsWith('/ops')

export default function AdminSidebar() {
  const pathname       = usePathname()
  const { can, email } = usePermissions()
  const logoUrl = useBrandLogo()
  const [open, setOpen] = useState(false)
  const closeRef = useRef<HTMLButtonElement>(null)
  // Narrow screens get the drawer; lg+ keeps the persistent sidebar. `hidden` (not
  // `inert`) is what actually removes the off-canvas links from the focus order below
  // lg, so this one value drives layout and the conditional `inert`.
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023.98px)')
    const sync = () => setNarrow(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  // Phone drawer: Escape closes it, focus moves into it, and the page behind stops scrolling
  useEffect(() => {
    if (!open) return
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [open])

  function isActive(href: string) {
    // '/admin', '/admin/loyalty', '/admin/reports' and '/admin/marketing' are prefixes of other nav
    // entries, so they only light up on an exact match (plus the menu item editor pages for '/admin').
    if (href === '/admin' && pathname.startsWith('/admin/menu/')) return true
    return href === '/admin' || href === '/admin/loyalty' || href === '/admin/reports' || href === '/admin/marketing'
      ? pathname === href
      : pathname.startsWith(href)
  }

  const current = NAV_GROUPS.flatMap((g) => g.items).find((i) => isActive(i.href))?.label ?? 'Admin'

  return (
    <>
      {/* Phone/tablet top bar — shown below lg, where the sidebar becomes a drawer.
          The admin layout pads content by its height (pt-14). */}
      <div className="lg:hidden fixed top-0 inset-x-0 z-30 h-14 flex items-center gap-2 px-3 bg-zinc-950/95 backdrop-blur border-b border-zinc-800/60">
        <button
          onClick={() => setOpen(true)}
          aria-label="Open navigation"
          aria-expanded={open}
          aria-controls="admin-nav"
          className="h-11 w-11 shrink-0 inline-flex items-center justify-center rounded-xl text-white bg-zinc-900 border border-zinc-800 hover:bg-zinc-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
        >
          <Menu size={18} aria-hidden="true" />
        </button>
        <p className="min-w-0 flex-1 truncate text-sm font-bold text-white">{current}</p>
        <Link
          href="/ops?view=kitchen"
          aria-label="Open the Kitchen Display"
          className="installed:hidden h-11 w-11 shrink-0 inline-flex items-center justify-center rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
        >
          <UtensilsCrossed size={18} aria-hidden="true" />
        </Link>
        <SignOutButton compact />
      </div>

      {/* Mobile overlay */}
      {open && (
        <div
          className="fixed inset-0 z-40 bg-black/60 lg:hidden"
          onClick={() => setOpen(false)}
        />
      )}

    {/* Closed on phones it slides fully off-canvas (invisible to the eye and to aria),
        rather than display:none, so its links stay in the DOM and open in place when the
        drawer does. The close button flips visibility at once so it can take focus. */}
    <aside
      id="admin-nav"
      aria-label="Admin navigation"
      {...(narrow && !open ? { inert: true } : {})}
      className={`w-60 max-w-[85vw] fixed left-0 top-0 h-full bg-zinc-950 border-r border-zinc-800/60 flex-col overflow-y-auto overscroll-contain z-50 duration-300 ease-in-out [scrollbar-width:thin] [scrollbar-color:var(--color-zinc-700)_transparent] ${narrow ? 'flex' : 'hidden lg:flex'} ${narrow && !open ? 'transition-[translate] -translate-x-full' : 'transition-[translate] translate-x-0'}`}
    >
      {/* Mobile close button */}
      <button
        ref={closeRef}
        onClick={() => setOpen(false)}
        aria-label="Close navigation"
        className="lg:hidden absolute top-3 right-3 w-11 h-11 flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
      >
        <X size={18} />
      </button>

      {/* Brand */}
      <div className="shrink-0 px-5 py-5 border-b border-zinc-800/60">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-brand-red flex items-center justify-center shrink-0 shadow-lg shadow-red-900/40">
            <Image src={brandLogo(logoUrl, DEFAULT_BRAND_MARK)} alt="New Chicken Time" width={28} height={28} className="w-7 h-7 object-contain" unoptimized={!!logoUrl} />
          </div>
          <div>
            <p className="text-sm font-bold text-white leading-tight">New Chicken Time</p>
            <p className="text-[10px] text-zinc-500 leading-tight mt-0.5">Admin Console</p>
          </div>
        </div>
      </div>

      {/* Nav groups */}
      <nav className="grow shrink-0 px-3 py-4 space-y-5">
        {NAV_GROUPS.map((group, index) => {
          const visible = group.items.filter((item) => can(item.permission))
          if (visible.length === 0) return null
          return (
            <div key={group.label}>
              <p className="text-[10px] font-bold text-zinc-600 uppercase tracking-[0.12em] px-3 mb-1.5">
                <span className="mr-1.5 tabular-nums text-zinc-700">{String(index + 1).padStart(2, '0')}</span>
                {group.label}
              </p>
              <div className="space-y-0.5">
                {visible.map((item) => {
                  const Icon   = item.icon
                  const active = isActive(item.href)
                  const ownTab = opensOwnTab(item.href)
                  return (
                    <Link
                      key={item.id}
                      href={item.href}
                      onClick={() => setOpen(false)}
                      {...(ownTab ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                      aria-current={active ? 'page' : undefined}
                      className={`w-full ${ownTab ? 'installed:hidden' : ''} flex items-center gap-3 py-2.5 text-[13px] font-medium transition-all duration-150 ${
                        active
                          ? 'bg-brand-red/10 text-white border-l-[3px] border-brand-red rounded-r-xl pl-[9px] pr-3'
                          : 'rounded-xl text-zinc-500 hover:text-zinc-200 hover:bg-zinc-900 border-l-[3px] border-transparent pl-[9px] pr-3'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-brand-red' : ''}`} />
                      {item.label}
                      {ownTab && <ExternalLink className="w-3 h-3 ml-auto opacity-40" aria-label="(opens in a new tab)" />}
                    </Link>
                  )
                })}
              </div>
            </div>
          )
        })}
      </nav>

      {/* App controls */}
      <div className="shrink-0 px-3 pb-2 border-t border-zinc-800/60 pt-3">
        <InstallAppControl appName="CT Admin" variant="sidebar" />
        <PushToggleButton role="admin" variant="sidebar" />
      </div>

      {/* Footer */}
      <div className="shrink-0 px-4 py-4 border-t border-zinc-800/60 space-y-2">
        {email && (
          <div className="px-3 py-2.5 rounded-xl bg-zinc-900 border border-zinc-800/60">
            <p className="text-[10px] text-zinc-600 leading-tight">Signed in as</p>
            <p className="text-xs text-zinc-300 font-medium truncate leading-tight mt-0.5">{email}</p>
          </div>
        )}
        <SignOutButton />
        <p className="text-[10px] text-zinc-700 px-3">v1.0 · Reigate</p>
      </div>
    </aside>
    </>
  )
}

'use client'

import Link from 'next/link'
import Image from 'next/image'
import { usePathname } from 'next/navigation'
import { useState, useEffect } from 'react'
import { Menu, X } from 'lucide-react'
import { supabase } from '@/lib/supabase-browser'
import { HeaderCartButton } from '@/components/Cart/HeaderCartButton'
import { StandaloneCartDrawer } from '@/components/Cart/StandaloneCartDrawer'
import { CART_CHANGED_EVENT, requestOpenCart, storedCartCount } from '@/lib/cart-events'
import { CART_SPENT_EVENT } from '@/lib/use-cart'
import { fetchOrderStatus, settlePlacedOrder } from '@/lib/checkout/placed-order'
import { brandLogo } from '@/lib/brand-logo'
import { useBrandLogo } from '@/lib/use-brand-logo'

const NAV_LINKS = [
  { label: 'Home',     href: '/' },
  { label: 'Deals',    href: '/deals' },
  { label: 'Menu',     href: '/order' },
  { label: 'About',    href: '/about' },
  { label: 'Contact',  href: '/contact' },
]

/** The two pages customers flip between, one tap away beside the hamburger below `lg`. */
const QUICK_TABS = [
  { label: 'Deals', href: '/deals' },
  { label: 'Menu',  href: '/order' },
]

/** Deals or Menu, including the pages under them. A deal opened under /order is still Deals. */
function activeTab(pathname: string | null): string | null {
  const under = (base: string) => pathname === base || !!pathname?.startsWith(`${base}/`)
  if (under('/deals') || under('/order/deal')) return '/deals'
  return under('/order') ? '/order' : null
}

export function SiteHeader() {
  const pathname = usePathname()
  const [open, setOpen]               = useState(false)
  const logoUrl                       = useBrandLogo()
  const [isLoggedIn, setIsLoggedIn]   = useState(false)
  const [loyaltyPoints, setLoyaltyPoints] = useState<number | null>(null)
  const [cartCount, setCartCount]     = useState(0)
  const [cartOpen, setCartOpen]       = useState(false)

  // The cart lives in sessionStorage, owned by whichever page is showing; the badge
  // re-reads it after every save and on navigation.
  useEffect(() => {
    function sync() {
      try { setCartCount(storedCartCount(sessionStorage)) } catch { setCartCount(0) }
    }
    // Back from Stripe by any route but the confirmation page: a paid order's cart is spent.
    async function settle() {
      sync()
      try { await settlePlacedOrder(sessionStorage, fetchOrderStatus) } catch { /* blocked storage */ }
    }
    void settle()
    // A page the back button restores whole does not run this effect again.
    const restored = (e: PageTransitionEvent) => { if (e.persisted) void settle() }
    const events = [CART_CHANGED_EVENT, CART_SPENT_EVENT]
    events.forEach((name) => window.addEventListener(name, sync))
    window.addEventListener('pageshow', restored)
    return () => {
      events.forEach((name) => window.removeEventListener(name, sync))
      window.removeEventListener('pageshow', restored)
    }
  }, [pathname])

  function openCart() {
    setOpen(false)
    // A page with its own drawer (menu, deals) opens it; elsewhere the header shows one.
    if (!requestOpenCart()) setCartOpen(true)
  }

  // Read again on navigation and when the customer comes back to the tab, so points added or
  // taken by the shop show without a reload.
  useEffect(() => {
    if (!isLoggedIn) return
    let stale = false
    function readPoints() {
      fetch('/api/loyalty/balance', { cache: 'no-store' }).then(async (r) => {
        if (!r.ok) return
        const d = await r.json()
        if (!stale) setLoyaltyPoints(d.balance ?? 0)
      }).catch(() => {})
    }
    readPoints()
    window.addEventListener('focus', readPoints)
    return () => { stale = true; window.removeEventListener('focus', readPoints) }
  }, [isLoggedIn, pathname])

  useEffect(() => {
    function syncFromSession(hasSession: boolean) {
      setIsLoggedIn(hasSession)
      if (!hasSession) setLoyaltyPoints(null)
    }

    supabase.auth.getSession().then(({ data: { session } }) => {
      syncFromSession(!!session)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      syncFromSession(!!session)
    })

    return () => subscription.unsubscribe()
  }, [])

  return (
    <header className="sticky top-0 z-50 bg-brand-dark border-b border-white/10 shadow-lg shadow-black/30">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-1 flex items-center justify-between gap-1 sm:gap-6">

        {/* Logo */}
        <Link href="/" className="flex items-center shrink-0">
          <Image
            src={brandLogo(logoUrl)}
            alt="Chicken Time Reigate Logo"
            width={700}
            height={150}
            className="h-8 w-auto max-w-[34vw] object-contain object-left sm:h-14 sm:max-w-none"
            unoptimized={!!logoUrl}
            // The header logo is above the fold on every page and is often the
            // largest paint, so it must load eagerly rather than be deferred.
            priority
          />
        </Link>

        {/* Desktop nav */}
        <nav className="hidden lg:flex items-center gap-1">
          {NAV_LINKS.map(({ label, href }) => (
            <Link
              key={href}
              href={href}
              className={`px-3 py-2 rounded-lg text-sm font-semibold transition-colors lg:px-4 ${
                pathname === href
                  ? 'bg-white/10 text-white'
                  : 'text-white/70 hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              {label}
            </Link>
          ))}
        </nav>

        {/* Mobile and tablet: Deals and Menu without opening the drawer */}
        <nav aria-label="Deals and menu" className="flex shrink-0 items-center gap-1 lg:hidden">
          {QUICK_TABS.map(({ label, href }) => {
            const active = activeTab(pathname) === href
            return (
              <Link
                key={href}
                href={href}
                onClick={() => setOpen(false)}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex min-h-11 items-center justify-center rounded-lg px-1.5 text-xs font-bold transition-colors min-[360px]:px-3 sm:px-5 sm:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70 ${
                  active ? 'bg-brand-red text-white' : 'text-white/80 hover:bg-white/10 hover:text-white'
                }`}
              >
                {label}
              </Link>
            )
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-1 lg:gap-2">
        {/* Desktop auth UI */}
        <div className="hidden lg:flex shrink-0 items-center gap-2">
          {isLoggedIn && loyaltyPoints !== null && (
            <Link
              href="/account"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-500/20 text-amber-400 text-xs font-bold hover:bg-amber-500/30 transition-colors"
            >
              <span aria-hidden="true">🎖️</span> {loyaltyPoints.toLocaleString()} pts
            </Link>
          )}
          {isLoggedIn ? (
            <Link
              href="/account"
              className="px-4 py-2 text-sm font-semibold text-white/80 hover:text-white transition-colors rounded-lg hover:bg-white/[0.08]"
            >
              My Account
            </Link>
          ) : (
            <>
              <Link
                href="/sign-in"
                className="px-4 py-2 text-sm font-semibold text-white/80 hover:text-white transition-colors rounded-lg hover:bg-white/[0.08]"
              >
                Sign In
              </Link>
              <Link
                href="/sign-up"
                className="px-4 py-2 text-sm font-bold bg-brand-red hover:bg-red-700 active:bg-red-800 text-white rounded-lg transition-colors shadow-md shadow-red-900/40"
              >
                Sign Up
              </Link>
            </>
          )}
        </div>

        <HeaderCartButton count={cartCount} onClick={openCart} />

        {/* Mobile hamburger */}
        <button
          className="lg:hidden w-10 h-10 flex items-center justify-center rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors"
          onClick={() => setOpen((o) => !o)}
          aria-label={open ? 'Close menu' : 'Open menu'}
          aria-expanded={open}
        >
          {open ? <X size={20} /> : <Menu size={20} />}
        </button>
        </div>
      </div>

      {/* Mobile drawer */}
      {open && (
        <div className="lg:hidden border-t border-white/10 bg-brand-dark px-4 pt-3 pb-5 space-y-1">
          {NAV_LINKS.map(({ label, href }) => (
            <Link
              key={href}
              href={href}
              onClick={() => setOpen(false)}
              className={`block px-4 py-3 rounded-lg text-sm font-semibold transition-colors ${
                pathname === href
                  ? 'bg-white/10 text-white'
                  : 'text-white/70 hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              {label}
            </Link>
          ))}
          <div className="flex gap-2 pt-3 border-t border-white/10 mt-3">
            {isLoggedIn ? (
              <Link
                href="/account"
                onClick={() => setOpen(false)}
                className="flex-1 text-center px-4 py-2.5 text-sm font-semibold text-white border border-white/20 rounded-lg hover:bg-white/[0.08] transition-colors"
              >
                {loyaltyPoints !== null ? (
                  <>
                    <span aria-hidden="true">🎖️</span> {loyaltyPoints.toLocaleString()} pts · My Account
                  </>
                ) : (
                  'My Account'
                )}
              </Link>
            ) : (
              <>
                <Link
                  href="/sign-in"
                  onClick={() => setOpen(false)}
                  className="flex-1 text-center px-4 py-2.5 text-sm font-semibold text-white border border-white/20 rounded-lg hover:bg-white/[0.08] transition-colors"
                >
                  Sign In
                </Link>
                <Link
                  href="/sign-up"
                  onClick={() => setOpen(false)}
                  className="flex-1 text-center px-4 py-2.5 text-sm font-bold bg-brand-red hover:bg-red-700 text-white rounded-lg transition-colors"
                >
                  Sign Up
                </Link>
              </>
            )}
          </div>
        </div>
      )}
      {cartOpen && <StandaloneCartDrawer onClose={() => setCartOpen(false)} />}
    </header>
  )
}

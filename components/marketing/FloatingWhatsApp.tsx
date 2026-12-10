'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { MessageCircle } from 'lucide-react'
import { getPublicMarketing } from '@/lib/marketing-public-client'
import { isDealBuilderPath, shouldShowFloatingWhatsApp } from '@/lib/marketing/floating-whatsapp'

/**
 * Bottom-right WhatsApp chat button.
 *
 * Sits at 5rem, above ScrollToTop (bottom-6, ~42px tall) and above the centred
 * CartPill (bottom-5, ~48px tall), so it never overlaps either at any width.
 * On the deal builders the pill is lifted to 7rem over a fixed Add bar below lg,
 * so the button goes to 11rem there. z-40 keeps it under the cookie bar (z-[60]).
 */
export function FloatingWhatsApp() {
  const pathname = usePathname()
  const [link, setLink] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    getPublicMarketing().then((m) => {
      if (alive) setLink(m.whatsapp?.showFloating ? m.whatsapp.link : null)
    })
    return () => { alive = false }
  }, [])

  if (!link || !shouldShowFloatingWhatsApp(pathname)) return null

  const offset = isDealBuilderPath(pathname)
    ? 'bottom-[calc(11rem+env(safe-area-inset-bottom))] lg:bottom-[calc(5rem+env(safe-area-inset-bottom))]'
    : 'bottom-[calc(5rem+env(safe-area-inset-bottom))]'

  return (
    <a
      href={link}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Chat with us on WhatsApp"
      className={`fixed right-4 sm:right-6 z-40 ${offset} flex h-14 w-14 items-center justify-center rounded-full bg-[#128C7E] text-white shadow-lg shadow-black/25 transition-transform hover:scale-105 hover:bg-[#075E54] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black`}
    >
      <MessageCircle size={26} aria-hidden="true" />
    </a>
  )
}

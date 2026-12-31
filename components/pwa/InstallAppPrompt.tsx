'use client'

import { useState, useSyncExternalStore } from 'react'
import { usePathname } from 'next/navigation'
import { Download, X } from 'lucide-react'
import { InstallGuide, useInstallApp } from './InstallAppControl'

const DISMISS_KEY = 'ct-install-prompt-dismissed'
/** Never interrupt paying. */
const HIDDEN_ON = ['/checkout', '/track']

const noSubscribe = () => () => {}
function readDismissed(): boolean {
  try { return localStorage.getItem(DISMISS_KEY) === '1' } catch { return false }
}

/**
 * Small dismissible "get the app" strip for customers. It sits in the page flow under
 * the sticky header (not fixed), so it can never cover the cart pill, the WhatsApp
 * button or the cookie bar, which all live at the bottom of the viewport.
 */
export function InstallAppPrompt() {
  const pathname = usePathname() ?? '/'
  const { mode, install, guideOpen, closeGuide } = useInstallApp()
  // Hidden on the server and until storage is read, so it never flashes for someone who dismissed it.
  const stored = useSyncExternalStore(noSubscribe, readDismissed, () => true)
  const [dismissedNow, setDismissed] = useState(false)
  const dismissed = stored || dismissedNow

  if (!mode || dismissed || HIDDEN_ON.some((p) => pathname === p || pathname.startsWith(`${p}/`))) return null

  const dismiss = () => {
    setDismissed(true)
    try { localStorage.setItem(DISMISS_KEY, '1') } catch { /* private mode: hide for this visit */ }
  }

  return (
    <div role="region" aria-label="Install the app" className="border-b border-white/10 bg-[#171515] text-white">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2">
        <p className="min-w-0 flex-1 text-sm text-white/80">
          <span className="font-bold text-white">Get the New Chicken Time app</span>
          <span className="hidden sm:inline"> · faster ordering from your home screen</span>
        </p>
        <button
          type="button"
          onClick={install}
          className="h-11 shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-brand-red px-3 text-sm font-bold text-white hover:bg-brand-red/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <Download size={14} aria-hidden="true" /> Install
        </button>
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss install prompt"
          className="-mr-2 h-11 w-11 shrink-0 inline-flex items-center justify-center rounded-lg text-white/50 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      {guideOpen && mode !== 'prompt' && <InstallGuide mode={mode} appName="New Chicken Time" onClose={closeGuide} />}
    </div>
  )
}

'use client'

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Download, Share, X } from 'lucide-react'
import { currentInstallPlatform, type InstallPlatform } from '@/lib/pwa/install-platform'
import { hasInstallPrompt, promptInstall, subscribeInstallPrompt } from '@/lib/pwa/install-prompt'

const noSubscribe = () => () => {}

/**
 * What this browser can do right now: `null` while hidden (installed already, no install
 * path, or Chrome has not offered its prompt yet), otherwise how to install.
 */
export function useInstallApp() {
  // Null on the server and during hydration: the server cannot know the device.
  const detected = useSyncExternalStore(noSubscribe, currentInstallPlatform, () => null)
  const [installed, setInstalled] = useState(false)
  const platform: InstallPlatform | null = installed ? 'standalone' : detected
  const promptReady = useSyncExternalStore(subscribeInstallPrompt, hasInstallPrompt, () => false)
  const [guideOpen, setGuideOpen] = useState(false)

  const mode: 'prompt' | 'ios' | 'mac-safari' | null =
    platform === 'chromium' ? (promptReady ? 'prompt' : null)
      : platform === 'ios' || platform === 'mac-safari' ? platform
        : null

  const install = useCallback(async () => {
    if (mode === 'prompt') {
      const outcome = await promptInstall()
      if (outcome === 'accepted') setInstalled(true)
    } else if (mode) {
      setGuideOpen(true)
    }
  }, [mode])

  return { mode, install, guideOpen, closeGuide: () => setGuideOpen(false) }
}

const STEPS: Record<'ios' | 'mac-safari', { title: string; steps: string[] }> = {
  ios: {
    title: 'Add to your Home Screen',
    steps: ['Tap the Share button in Safari’s toolbar.', 'Scroll down and tap Add to Home Screen.', 'Tap Add. The app opens from your Home Screen.'],
  },
  'mac-safari': {
    title: 'Add to your Dock',
    steps: ['In Safari’s menu bar, click File.', 'Click Add to Dock.', 'Click Add. The app opens from your Dock.'],
  },
}

export function InstallGuide({ mode, appName, onClose }: { mode: 'ios' | 'mac-safari'; appName: string; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  const guide = STEPS[mode]

  return (
    <div className="fixed inset-0 z-[400] flex items-end sm:items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-guide-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#171515] p-5 text-white shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-white/50">Install {appName}</p>
            <h2 id="install-guide-title" className="mt-0.5 text-lg font-black">{guide.title}</h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="-mr-2 -mt-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white/60 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <ol className="mt-4 space-y-3">
          {guide.steps.map((step, i) => (
            <li key={step} className="flex gap-3 text-sm leading-snug text-white/80">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-red text-xs font-bold text-white tabular-nums">{i + 1}</span>
              <span className="pt-0.5">
                {step}
                {mode === 'ios' && i === 0 && <Share size={14} className="ml-1 inline -mt-0.5 text-sky-400" aria-label="Share icon" />}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}

const VARIANTS = {
  // Footer: reads like the neighbouring legal links.
  link: 'min-h-11 inline-flex items-center gap-1.5 rounded px-1 -mx-1 hover:text-white/60 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-red',
  // Dark staff headers (kitchen, dispatch, driver).
  button: 'h-11 shrink-0 inline-flex items-center gap-2 rounded-lg bg-white/10 px-3 text-sm font-bold text-white/80 hover:bg-white/20 hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red',
  // Admin sidebar row.
  sidebar: 'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-medium text-zinc-500 hover:text-zinc-200 hover:bg-zinc-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-red',
} as const

/**
 * "Install App". Hidden when the app already runs installed or the browser has no
 * install path; one tap on Chrome/Edge, a step-by-step guide on Safari.
 */
export function InstallAppControl({ appName, variant = 'button', compact = false }: {
  appName: string
  variant?: keyof typeof VARIANTS
  /** Icon only (keeps a crowded phone header on one row). */
  compact?: boolean
}) {
  const { mode, install, guideOpen, closeGuide } = useInstallApp()
  if (!mode) return null
  return (
    <>
      <button
        type="button"
        onClick={install}
        aria-label={compact ? `Install ${appName} app` : undefined}
        className={`${VARIANTS[variant]} ${compact ? 'w-11 justify-center px-0' : ''}`}
      >
        <Download size={variant === 'sidebar' ? 16 : 14} aria-hidden="true" className={variant === 'sidebar' ? 'w-4 h-4' : ''} />
        {!compact && 'Install App'}
      </button>
      {guideOpen && mode !== 'prompt' && <InstallGuide mode={mode} appName={appName} onClose={closeGuide} />}
    </>
  )
}

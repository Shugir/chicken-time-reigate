/**
 * Which install path this browser offers. Pure, so every platform is unit-tested from a
 * user-agent string instead of a real device.
 *
 *  - standalone:  already running as an installed app; show nothing.
 *  - chromium:    Chrome / Edge / Samsung on Windows, macOS, Android, ChromeOS. Installs
 *                 through the captured `beforeinstallprompt` event (one tap).
 *  - ios:         iPhone and iPad (iPadOS reports a Mac UA with touch points). Manual:
 *                 Share → Add to Home Screen.
 *  - mac-safari:  Safari on macOS 14+. Manual: File → Add to Dock.
 *  - unsupported: Firefox desktop and anything else with no install path.
 */
export type InstallPlatform = 'standalone' | 'chromium' | 'ios' | 'mac-safari' | 'unsupported'

export interface InstallPlatformInput {
  userAgent: string
  maxTouchPoints: number
  /** matchMedia('(display-mode: standalone)').matches */
  displayStandalone: boolean
  /** iOS Safari's non-standard navigator.standalone */
  navigatorStandalone?: boolean
}

export function detectInstallPlatform(input: InstallPlatformInput): InstallPlatform {
  if (input.displayStandalone || input.navigatorStandalone) return 'standalone'
  const ua = input.userAgent

  const iPadAsMac = /Macintosh/.test(ua) && input.maxTouchPoints > 1
  if (/iPhone|iPad|iPod/.test(ua) || iPadAsMac) return 'ios'

  if (/Firefox\/|FxiOS\//.test(ua)) return 'unsupported'
  if (/Chrome\/|Chromium\/|Edg\/|SamsungBrowser\//.test(ua)) return 'chromium'
  if (/Macintosh/.test(ua) && /Version\/[\d.]+.*Safari\//.test(ua)) return 'mac-safari'
  return 'unsupported'
}

/** Read the live browser. Null on the server. */
export function currentInstallPlatform(): InstallPlatform | null {
  if (typeof window === 'undefined') return null
  const nav = window.navigator as Navigator & { standalone?: boolean }
  return detectInstallPlatform({
    userAgent: nav.userAgent,
    maxTouchPoints: nav.maxTouchPoints ?? 0,
    displayStandalone: window.matchMedia?.('(display-mode: standalone)').matches ?? false,
    navigatorStandalone: nav.standalone === true,
  })
}

import { describe, it, expect } from 'vitest'
import { detectInstallPlatform, type InstallPlatformInput } from './install-platform'

const UA = {
  androidChrome: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  androidSamsung: 'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
  windowsChrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  windowsEdge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  macChrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  windowsFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
}

const input = (userAgent: string, over: Partial<InstallPlatformInput> = {}): InstallPlatformInput =>
  ({ userAgent, maxTouchPoints: 0, displayStandalone: false, ...over })

describe('detectInstallPlatform', () => {
  it.each([
    ['Android Chrome', UA.androidChrome, 5, 'chromium'],
    ['Android Samsung Internet', UA.androidSamsung, 5, 'chromium'],
    ['Windows Chrome', UA.windowsChrome, 0, 'chromium'],
    ['Windows Edge', UA.windowsEdge, 0, 'chromium'],
    ['Mac Chrome', UA.macChrome, 0, 'chromium'],
    ['Mac Safari', UA.macSafari, 0, 'mac-safari'],
    ['iPhone Safari', UA.iphone, 5, 'ios'],
    ['iPhone Chrome', UA.iphoneChrome, 5, 'ios'],
    ['iPad (desktop-class UA, touch)', UA.macSafari, 5, 'ios'],
    ['Windows Firefox', UA.windowsFirefox, 0, 'unsupported'],
  ] as const)('%s → %s', (_name, ua, touch, want) => {
    expect(detectInstallPlatform(input(ua, { maxTouchPoints: touch }))).toBe(want)
  })

  it('standalone display mode wins on every platform', () => {
    for (const ua of Object.values(UA)) {
      expect(detectInstallPlatform(input(ua, { displayStandalone: true }))).toBe('standalone')
    }
  })

  it('iOS home-screen apps report navigator.standalone', () => {
    expect(detectInstallPlatform(input(UA.iphone, { maxTouchPoints: 5, navigatorStandalone: true }))).toBe('standalone')
  })
})

import { describe, expect, it } from 'vitest'
import { checkHeroSize, DEFAULT_HERO, HERO_MIN, heroBox, heroImage, heroPath, parseHeroPath, visibleShare } from './hero'

const url = (p: string) => `https://img.test/${p}`
const ID = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'

describe('hero picture size', () => {
  it('needs enough pixels for the largest hero, which is the screen less the header', () => {
    expect(heroBox({ width: 375, height: 812 })).toEqual({ width: 375, height: 748 })
    expect(HERO_MIN).toEqual({ width: 1920, height: 1016 })
  })

  it('accepts the smallest size, a full HD photo and the suggested size', () => {
    for (const [width, height] of [[1920, 1016], [1920, 1080], [2400, 1500], [4000, 3000]]) {
      expect(checkHeroSize({ width, height }), `${width}x${height}`).toMatchObject({ ok: true, error: null })
    }
  })

  it('refuses one pixel short, giving the size needed and the size sent', () => {
    const check = checkHeroSize({ width: 1919, height: 1016 })
    expect(check.ok).toBe(false)
    expect(check.error).toContain('must be at least 1920 x 1016 pixels; yours is 1919 x 1016 pixels')
    expect(check.error).toContain('blurry on desktop.')
    expect(checkHeroSize({ width: 1920, height: 1015 }).ok).toBe(false)
  })

  it('says which views a small picture fails on', () => {
    const { views, error } = checkHeroSize({ width: 1200, height: 800 })
    expect(views.map((v) => v.ok)).toEqual([true, false, false])
    expect(error).toContain('blurry on tablet and desktop')
  })

  it('refuses a banner that a phone would crop to a sliver, however many pixels it has', () => {
    const { ok, error, views } = checkHeroSize({ width: 3876, height: 1056 })
    expect(ok).toBe(false)
    expect(error).toContain('too wide for a phone')
    expect(error).toContain('yours is 3876 x 1056')
    expect(views.find((v) => v.key === 'mobile')).toMatchObject({ ok: false })
  })

  it('refuses a very tall picture', () => {
    expect(checkHeroSize({ width: 2000, height: 6000 }).error).toContain('too tall')
  })

  it('works out how much of a picture is left after cropping', () => {
    expect(visibleShare({ width: 2000, height: 1000 }, { width: 500, height: 1000 })).toBeCloseTo(0.25)
    expect(visibleShare({ width: 1000, height: 1000 }, { width: 2000, height: 1000 })).toBeCloseTo(0.5)
  })
})

describe('hero picture path', () => {
  it('carries the size, and gives the browser the width it is really drawn at', () => {
    const path = heroPath(ID, { width: 2400, height: 1500 })
    expect(parseHeroPath(path)).toEqual({ width: 2400, height: 1500 })
    expect(heroImage(path, url)).toMatchObject({ src: `https://img.test/${path}`, sizes: 'max(100vw, 160vh)' })
  })

  it('shows the default for nothing, or anything that is not one of our uploads', () => {
    for (const bad of [null, undefined, '', 'https://evil.test/x.webp', `../home-hero/${ID}-2400x1500.webp`, `home-hero/${ID}.webp`, `home-hero/${ID}-2400x1500.webp?x`]) {
      expect(heroImage(bad, url)).toBe(DEFAULT_HERO)
    }
    expect(DEFAULT_HERO.sizes).toBe('max(100vw, 200vh)')
  })
})

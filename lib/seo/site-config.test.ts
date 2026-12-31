import { afterEach, describe, expect, it } from 'vitest'
import { absoluteUrl, getSiteUrl } from './site-config'

const ORIGINAL = process.env.NEXT_PUBLIC_SITE_URL

afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.NEXT_PUBLIC_SITE_URL
  else process.env.NEXT_PUBLIC_SITE_URL = ORIGINAL
})

describe('getSiteUrl', () => {
  it('uses NEXT_PUBLIC_SITE_URL when set', () => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://newchickentime.com'
    expect(getSiteUrl()).toBe('https://newchickentime.com')
  })

  it('strips a trailing slash so joins never double up', () => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://newchickentime.com/'
    expect(getSiteUrl()).toBe('https://newchickentime.com')
  })

  it('falls back to localhost in development', () => {
    delete process.env.NEXT_PUBLIC_SITE_URL
    expect(getSiteUrl()).toBe('http://localhost:3000')
  })

  it('falls back to the canonical domain on a production deploy', () => {
    delete process.env.NEXT_PUBLIC_SITE_URL
    const prev = process.env.VERCEL_ENV
    process.env.VERCEL_ENV = 'production'
    try {
      expect(getSiteUrl()).toBe('https://newchickentime.com')
    } finally {
      if (prev === undefined) delete process.env.VERCEL_ENV
      else process.env.VERCEL_ENV = prev
    }
  })

  it('ignores a placeholder value that still contains brackets', () => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://your-domain.co.uk'
    expect(getSiteUrl()).toBe('https://your-domain.co.uk')
  })
})

describe('absoluteUrl', () => {
  it('joins a leading-slash path', () => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://newchickentime.com'
    expect(absoluteUrl('/deals')).toBe('https://newchickentime.com/deals')
  })

  it('adds the slash to a bare segment', () => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://newchickentime.com'
    expect(absoluteUrl('deals')).toBe('https://newchickentime.com/deals')
  })

  it('maps the root path to the bare origin', () => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://newchickentime.com'
    expect(absoluteUrl('/')).toBe('https://newchickentime.com')
  })

  it('passes through an already absolute URL', () => {
    process.env.NEXT_PUBLIC_SITE_URL = 'https://newchickentime.com'
    expect(absoluteUrl('https://cdn.example.com/a.jpg')).toBe('https://cdn.example.com/a.jpg')
  })
})

import { describe, expect, it } from 'vitest'
import { buildRobots } from './robots'

const base = { siteUrl: 'https://chickentime.co.uk', extraDisallow: [] as string[] }

/** The generated rules are a single rule, but MetadataRoute types allow an array. */
function firstRule(result: ReturnType<typeof buildRobots>) {
  const rules = result.rules
  return (Array.isArray(rules) ? rules[0] : rules) as { allow?: string; disallow?: string[] }
}

describe('buildRobots', () => {
  it('allows the public site', () => {
    expect(firstRule(buildRobots(base)).allow).toBe('/')
  })

  it('disallows every private area', () => {
    expect(firstRule(buildRobots(base)).disallow).toEqual(expect.arrayContaining([
      '/admin', '/admin/', '/kitchen', '/account', '/driver', '/checkout', '/api/', '/sign-in', '/sign-up', '/track',
    ]))
  })

  it('advertises the sitemap absolutely', () => {
    expect(buildRobots(base).sitemap).toBe('https://chickentime.co.uk/sitemap.xml')
  })

  it('appends admin-supplied extra disallow rules', () => {
    const disallow = firstRule(buildRobots({ ...base, extraDisallow: ['/preview', '  /draft  '] })).disallow!
    expect(disallow).toEqual(expect.arrayContaining(['/preview', '/draft']))
  })

  it('ignores blank extra entries', () => {
    const disallow = firstRule(buildRobots({ ...base, extraDisallow: ['', '   '] })).disallow!
    expect(disallow.every((d) => d.trim() !== '')).toBe(true)
  })

  it('does not duplicate a rule the defaults already cover', () => {
    const disallow = firstRule(buildRobots({ ...base, extraDisallow: ['/admin'] })).disallow!
    expect(disallow.filter((d) => d === '/admin')).toHaveLength(1)
  })
})

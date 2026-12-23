import { describe, expect, it } from 'vitest'
import { AI_SEARCH_BOTS, AI_TRAINING_BOTS, buildRobots } from './robots'

const base = { siteUrl: 'https://newchickentime.com', extraDisallow: [] as string[] }

type Rule = { userAgent?: string | string[]; allow?: string | string[]; disallow?: string | string[] }

function rules(result: ReturnType<typeof buildRobots>): Rule[] {
  return (Array.isArray(result.rules) ? result.rules : [result.rules]) as Rule[]
}
const star = (r: ReturnType<typeof buildRobots>) => rules(r).find((x) => x.userAgent === '*')!
const group = (r: ReturnType<typeof buildRobots>, bot: string) =>
  rules(r).find((x) => Array.isArray(x.userAgent) && x.userAgent.includes(bot))!

describe('buildRobots', () => {
  it('allows the public pages and llms.txt', () => {
    expect(star(buildRobots(base)).allow).toEqual(
      expect.arrayContaining(['/', '/deals', '/order', '/about', '/contact', '/llms.txt']),
    )
  })

  it('allows the Google Merchant Center feed for every open group, and for Googlebot even when search is blocked', () => {
    const open = buildRobots({ siteUrl: 'https://x.test', extraDisallow: [] })
    const rules = open.rules as Array<{ userAgent: string | string[]; allow?: string | string[] }>
    expect(rules[0].allow).toContain('/feeds/google-merchant.xml')
    const shut = buildRobots({ siteUrl: 'https://x.test', extraDisallow: [], allowAiSearch: false })
    const google = (shut.rules as typeof rules).find((r) => Array.isArray(r.userAgent) && r.userAgent.includes('Googlebot'))
    expect(google?.allow).toEqual(['/feeds/google-merchant.xml', '/feeds/google-promotions.xml'])
  })

  it('allows the refund policy page', () => {
    const rules = buildRobots({ siteUrl: 'https://x.test', extraDisallow: ['/refund'] }).rules as Array<{ allow?: string[] }>
    expect(rules[0].allow).toContain('/refund-policy')
  })

  it('disallows every private area, including dispatch and the bare /api', () => {
    expect(star(buildRobots(base)).disallow).toEqual(expect.arrayContaining([
      '/admin', '/kitchen', '/dispatch', '/driver', '/api', '/account', '/checkout',
    ]))
  })

  it('advertises the sitemap absolutely', () => {
    expect(buildRobots(base).sitemap).toBe('https://newchickentime.com/sitemap.xml')
  })

  it('appends admin-supplied extra rules without blanks or duplicates', () => {
    const disallow = star(buildRobots({ ...base, extraDisallow: ['/preview', '  /draft  ', '', '/admin'] })).disallow as string[]
    expect(disallow).toEqual(expect.arrayContaining(['/preview', '/draft']))
    expect(disallow.every((d) => d.trim() !== '')).toBe(true)
    expect(disallow.filter((d) => d === '/admin')).toHaveLength(1)
  })

  it('defaults: AI search allowed, AI training blocked', () => {
    const r = buildRobots(base)
    expect(group(r, 'OAI-SearchBot').allow).toContain('/')
    expect(group(r, 'GPTBot').disallow).toBe('/')
  })

  it('names every search and training bot from the spec', () => {
    const r = buildRobots(base)
    for (const bot of AI_SEARCH_BOTS) expect(group(r, bot)).toBeDefined()
    for (const bot of AI_TRAINING_BOTS) expect(group(r, bot)).toBeDefined()
    expect(AI_SEARCH_BOTS).toEqual(expect.arrayContaining(['OAI-SearchBot', 'PerplexityBot', 'Claude-SearchBot', 'Googlebot', 'Bingbot']))
    expect(AI_TRAINING_BOTS).toEqual(expect.arrayContaining(['GPTBot', 'ClaudeBot', 'Google-Extended', 'CCBot', 'Bytespider']))
  })

  it('blocks AI search bots when switched off', () => {
    expect(group(buildRobots({ ...base, allowAiSearch: false }), 'PerplexityBot').disallow).toBe('/')
  })

  it('opens training bots when switched on, still keeping private routes out', () => {
    const g = group(buildRobots({ ...base, allowAiTraining: true }), 'ClaudeBot')
    expect(g.allow).toContain('/')
    expect(g.disallow).toEqual(expect.arrayContaining(['/admin', '/api', '/account']))
  })

  it('named open groups repeat the private disallow list', () => {
    expect(group(buildRobots(base), 'Googlebot').disallow).toEqual(expect.arrayContaining(['/kitchen', '/dispatch']))
  })
})

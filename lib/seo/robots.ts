import type { MetadataRoute } from 'next'

export interface RobotsInput {
  siteUrl:       string
  extraDisallow: string[]
}

const DEFAULT_DISALLOW = [
  '/admin',
  '/admin/',
  '/kitchen',
  '/account',
  '/driver',
  '/checkout',
  '/api/',
  '/sign-in',
  '/sign-up',
  '/track',
]

export function buildRobots(input: RobotsInput): MetadataRoute.Robots {
  const extra = input.extraDisallow
    .map((rule) => rule.trim())
    .filter((rule) => rule !== '')

  const disallow = [...new Set([...DEFAULT_DISALLOW, ...extra])]

  return {
    rules: [{ userAgent: '*', allow: '/', disallow }],
    sitemap: `${input.siteUrl}/sitemap.xml`,
    host: input.siteUrl,
  }
}

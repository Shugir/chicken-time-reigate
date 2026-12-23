import type { MetadataRoute } from 'next'
import { MERCHANT_FEED_PATH, PROMOTIONS_FEED_PATH } from './site-config'

export interface RobotsInput {
  siteUrl:       string
  extraDisallow: string[]
  /** AI answer engines plus Google and Bing search. Defaults to allowed. */
  allowAiSearch?:   boolean
  /** Crawlers that collect model-training data. Defaults to blocked. */
  allowAiTraining?: boolean
}

/** Staff, customer-account and API routes: never crawled by anyone. */
export const PRIVATE_DISALLOW = [
  '/admin',
  '/admin/',
  '/kitchen',
  '/dispatch',
  '/ops',
  '/offline',
  '/driver',
  '/account',
  '/checkout',
  '/api',
  '/api/',
  '/sign-in',
  '/sign-up',
  '/forgot-password',
  '/reset-password',
  '/track',
]

/** Public pages named explicitly so a broad extra rule cannot hide them. */
export const PUBLIC_ALLOW = ['/', '/deals', '/order', '/about', '/contact', '/refund-policy', '/llms.txt', MERCHANT_FEED_PATH, PROMOTIONS_FEED_PATH]

/** Search and answer engines that cite and link back to the site. */
export const AI_SEARCH_BOTS = ['OAI-SearchBot', 'PerplexityBot', 'Claude-SearchBot', 'Googlebot', 'Bingbot']

/** Crawlers that gather training data; blocking them does not affect search. */
export const AI_TRAINING_BOTS = ['GPTBot', 'ClaudeBot', 'Google-Extended', 'CCBot', 'Bytespider']

/**
 * A crawler that matches a named group ignores the `*` group entirely, so every
 * named group repeats the private disallow list. A blocked group is `Disallow: /`.
 */
export function buildRobots(input: RobotsInput): MetadataRoute.Robots {
  const extra = input.extraDisallow
    .map((rule) => rule.trim())
    .filter((rule) => rule !== '')

  const disallow = [...new Set([...PRIVATE_DISALLOW, ...extra])]
  const open = { allow: PUBLIC_ALLOW, disallow }
  const blocked = { disallow: '/' }

  const allowSearch = input.allowAiSearch ?? true
  const allowTraining = input.allowAiTraining ?? false

  return {
    rules: [
      { userAgent: '*', ...open },
      // Googlebot fetches the Merchant Center feeds, so they stay reachable even when search is blocked.
      { userAgent: AI_SEARCH_BOTS, ...(allowSearch ? open : { allow: [MERCHANT_FEED_PATH, PROMOTIONS_FEED_PATH], disallow: '/' }) },
      { userAgent: AI_TRAINING_BOTS, ...(allowTraining ? open : blocked) },
    ],
    sitemap: `${input.siteUrl}/sitemap.xml`,
    host: input.siteUrl,
  }
}

import { describe, it, expect } from 'vitest'
import {
  campaignLandingPath, campaignSlug, clip, composePost, initialVisual, isAllowedTargetPath, isCampaignSlug,
  parseCampaignPack, parseCampaignPackInput, parseCampaignWrite, shareImage, targetPathFor,
} from './campaigns'

const DEAL = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const DEAL_2 = '99999999-bbbb-4ccc-8ddd-eeeeeeeeeeee'

describe('target allow-list', () => {
  it('allows only /, /deals, /order and /deals/<uuid>', () => {
    for (const ok of ['/', '/deals', '/order', `/deals/${DEAL}`]) expect(isAllowedTargetPath(ok)).toBe(true)
    for (const bad of ['', '/admin', '/deals/', '/deals/abc', `/deals/${DEAL}/x`, `//evil.com`, 'https://evil.com',
      `/deals/${DEAL}?a=1`, '/order#x', '/ORDER', null, 42]) expect(isAllowedTargetPath(bad)).toBe(false)
  })

  it('maps target types to paths', () => {
    expect(targetPathFor('home')).toBe('/')
    expect(targetPathFor('menu')).toBe('/order')
    expect(targetPathFor('item')).toBe('/order')
    expect(targetPathFor('deal', DEAL)).toBe(`/deals/${DEAL}`)
    expect(targetPathFor('deal', '../admin')).toBeNull()
  })
})

describe('slugs and links', () => {
  it('builds a URL-safe slug with a random tail', () => {
    expect(campaignSlug('Friday Wings Deal!', 'x9a2')).toBe('friday-wings-deal-x9a2')
    const random = campaignSlug('Café Crème')
    expect(random).toMatch(/^cafe-creme-[a-z0-9]{4}$/)
    expect(isCampaignSlug(random)).toBe(true)
    expect(isCampaignSlug('../etc')).toBe(false)
    expect(isCampaignSlug('A-B')).toBe(false)
  })

  it('tags the landing path with utm source, medium and campaign', () => {
    expect(campaignLandingPath({ target_path: `/deals/${DEAL}`, platform: 'x', utm_campaign: 'friday-wings' }))
      .toBe(`/deals/${DEAL}?utm_source=x&utm_medium=social&utm_campaign=friday-wings`)
  })

  it('never lands on an unsafe path even if one reached the row', () => {
    expect(campaignLandingPath({ target_path: 'https://evil.com', platform: 'facebook', utm_campaign: 'a' }))
      .toMatch(/^\/\?utm_source=facebook/)
  })

  it('clips titles to the limit with an ellipsis', () => {
    expect(clip('short', 60)).toBe('short')
    const long = clip('word '.repeat(30), 60)
    expect(long.length).toBeLessThanOrEqual(60)
    expect(long.endsWith('…')).toBe(true)
  })

  it('composes a post with the link before the hashtags', () => {
    expect(composePost({ headline: 'H', caption: 'C', cta: 'Go', hashtags: ['#a', '#b'] }, 'https://l'))
      .toBe('H\n\nC\n\nGo\n\nhttps://l\n\n#a #b')
  })
})

describe('parseCampaignWrite', () => {
  const valid = { name: 'Wings', target_path: '/', platform: 'multi', og_title: 'T', og_description: 'D' }

  it('accepts a create and fills utm and copy defaults', () => {
    const r = parseCampaignWrite(valid, false)
    expect(r).toMatchObject({ ok: true, value: { utm_campaign: 'wings', image_url: null, generated_copy: {}, deal_id: null } })
  })

  it('requires every field on create but only sent fields on patch', () => {
    expect(parseCampaignWrite({ ...valid, og_title: '' }, false).ok).toBe(false)
    expect(parseCampaignWrite({ name: 'New name' }, true)).toEqual({ ok: true, value: { name: 'New name' } })
    expect(parseCampaignWrite({}, true).ok).toBe(false)
  })

  it('keeps deal_id in step with the target', () => {
    const toDeal = parseCampaignWrite({ target_path: `/deals/${DEAL}`, deal_id: DEAL_2 }, true)
    expect(toDeal.ok && toDeal.value.deal_id).toBe(DEAL)
    const toHome = parseCampaignWrite({ target_path: '/' }, true)
    expect(toHome.ok && toHome.value.deal_id).toBeNull()
  })

  it('drops unknown platforms in generated copy', () => {
    const r = parseCampaignWrite({ ...valid, generated_copy: { myspace: { caption: 'x' }, x: { caption: 'hi', hashtags: ['a b'] } } }, false)
    expect(r.ok && r.value.generated_copy).toEqual({ x: { headline: '', caption: 'hi', hashtags: ['#ab'], cta: '' } })
  })
})

describe('campaign pack', () => {
  it('validates input', () => {
    expect(parseCampaignPackInput({ targetType: 'deal', platforms: ['x'] }).ok).toBe(false)
    expect(parseCampaignPackInput({ targetType: 'home', platforms: [] }).ok).toBe(false)
    expect(parseCampaignPackInput({ targetType: 'home', platforms: ['x'], tone: 'rude' }).ok).toBe(false)
    expect(parseCampaignPackInput({ targetType: 'home', platforms: ['x', 'myspace', 'facebook'] }))
      .toMatchObject({ ok: true, value: { platforms: ['facebook', 'x'], tone: 'friendly' } })
  })

  it('returns null without a title or a post', () => {
    expect(parseCampaignPack({ posts: { x: { caption: 'a' } } }, ['x'], 'n')).toBeNull()
    expect(parseCampaignPack({ ogTitle: 'T', posts: {} }, ['x'], 'n')).toBeNull()
  })

  it('keeps only requested platforms', () => {
    const pack = parseCampaignPack({ ogTitle: 'T', posts: { x: { caption: 'a' }, tiktok: { caption: 'b' } } }, ['x'], 'Fallback name')
    expect(pack && Object.keys(pack.posts)).toEqual(['x'])
    expect(pack?.campaignName).toBe('Fallback name')
  })
})

describe('share image (stale image regression)', () => {
  const site = '/og.png'

  it('shows the picked deal photo, and the new one as soon as the deal changes', () => {
    const v = initialVisual('new|deal:a')
    expect(shareImage(v, 'new|deal:a', 'https://img/a.jpg', site)).toBe('https://img/a.jpg')
    expect(shareImage(v, 'new|deal:b', 'https://img/b.jpg', site)).toBe('https://img/b.jpg')
  })

  it('an upload or generated image for one deal is not shown for another deal', () => {
    const uploaded = { targetKey: 'new|deal:a', source: 'upload' as const, url: 'https://up/1.png' }
    expect(shareImage(uploaded, 'new|deal:a', 'https://img/a.jpg', site)).toBe('https://up/1.png')
    expect(shareImage(uploaded, 'new|deal:b', 'https://img/b.jpg', site)).toBe('https://img/b.jpg')
    expect(shareImage(uploaded, 'new|home:', null, site)).toBe(site)
  })

  it('a new upload or generation replaces the previous one at once', () => {
    const first = { targetKey: 'k', source: 'generate' as const, url: 'https://gen/1.png' }
    const second = { ...first, url: 'https://gen/2.png' }
    expect(shareImage(first, 'k', null, site)).toBe('https://gen/1.png')
    expect(shareImage(second, 'k', null, site)).toBe('https://gen/2.png')
  })

  it('switching saved campaigns drops the previous campaign image', () => {
    const campaignA = { targetKey: 'camp-a|home:', source: 'upload' as const, url: 'https://up/a.png' }
    expect(shareImage(campaignA, 'camp-b|home:', null, site)).toBe(site)
  })

  it('choosing the item photo again shows the item photo, not the old upload', () => {
    const back = { targetKey: 'k', source: 'item' as const, url: 'https://up/old.png' }
    expect(shareImage(back, 'k', 'https://img/item.jpg', site)).toBe('https://img/item.jpg')
  })
})

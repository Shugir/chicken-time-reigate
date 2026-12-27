import { describe, expect, it } from 'vitest'
import { isBot, visitKeys, visitPage } from './visits'

describe('visitPage', () => {
  it.each([['/', '/'], ['/order', '/order'], ['/deals/abc-123?x=1', '/deals'], ['/Track/REF1', '/track'], ['/wp-login.php', '/other'], ['/constructor', '/other']])('%s counts as %s', (path, page) => {
    expect(visitPage(path)).toBe(page)
  })
  it.each(['/admin', '/admin/orders', '/kitchen', '/ops?view=kitchen', '/driver', '/api/x', '/unsubscribe?t=1', 'order', '', null, 5, `/${'a'.repeat(600)}`])('%s is not counted', (path) => {
    expect(visitPage(path)).toBeNull()
  })
})

it('spots bots and missing browsers', () => {
  expect(['Googlebot/2.1', 'GPTBot/1.0', 'curl/8', 'Mozilla HeadlessChrome/1', '', null].every(isBot)).toBe(true)
  expect(isBot('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36')).toBe(false)
})

it('keys are stable for a visitor and differ by browser, network and secret', () => {
  const a = visitKeys('1.2.3.4', 'A', 's')
  expect(visitKeys('1.2.3.4', 'A', 's')).toEqual(a)
  expect(visitKeys('1.2.3.4', 'B', 's')).toMatchObject({ network: a.network })
  expect(new Set([a.visitor, a.network, visitKeys('1.2.3.4', 'B', 's').visitor, visitKeys('1.2.3.5', 'A', 's').visitor, visitKeys('1.2.3.4', 'A', 't').visitor]).size).toBe(5)
})

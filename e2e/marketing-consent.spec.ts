import { test, expect, type Page } from '@playwright/test'
import { createUnsubscribeToken } from '../lib/marketing/unsubscribe-token'

/**
 * Marketing consent end to end against the local stack, nothing stubbed: the sign-up box,
 * the account switch, and unsubscribing by link and by one click. Each test makes a real
 * account through the form and closes it again.
 */

const token = (userId: string, ms = 86_400_000) => createUnsubscribeToken(userId, new Date(Date.now() + ms))
const CONSENT = 'Send me exclusive New Chicken Time voucher codes and savings booklets by email (unsubscribe anytime).'
const theSwitch = (page: Page) => page.getByRole('switch', { name: 'Voucher emails' })

async function shot(page: Page, name: string) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(extra, 'no horizontal page scroll').toBeLessThanOrEqual(1)
  await page.screenshot({ path: `e2e/__screenshots__/consent-${name}-${test.info().project.name}.png` })
}

/** Opens the setting afresh, and returns the account's id from the request it makes. */
async function openSetting(page: Page): Promise<string> {
  const asked = page.waitForRequest(/customer_marketing_preferences/)
  await page.goto('/account?tab=account')
  const id = new URL((await asked).url()).searchParams.get('user_id')!.replace('eq.', '')
  await expect(theSwitch(page)).toBeVisible()
  return id
}

test.describe('with an account', () => {
  async function signUp(page: Page, tick: boolean) {
    await page.goto('/sign-up')
    await page.getByLabel('Full name').fill('Consent Tester')
    await page.getByLabel('Phone number').fill('07700 900123')
    await page.getByLabel('Email address').fill(`e2e-consent-${Date.now()}@example.com`)
    await page.getByLabel('Password', { exact: true }).fill('local-e2e-only')
    await page.getByLabel('Confirm password').fill('local-e2e-only')
    const box = page.getByRole('checkbox', { name: CONSENT })
    await expect(box).not.toBeChecked()
    if (tick) await box.check()
    await box.scrollIntoViewIfNeeded()
    await shot(page, `sign-up-${tick ? 'ticked' : 'default'}`)
    const welcomed = page.waitForRequest('**/api/vouchers/welcome')
    await page.getByRole('button', { name: /Create Account/ }).click()
    await welcomed
  }
  test.afterEach(async ({ page }) => {
    expect((await page.request.post('/api/account/close')).ok()).toBe(true)
  })

  test('a ticked box opts in, and the emailed link opts out only when the button is pressed', async ({ page, request }) => {
    await signUp(page, true)
    const id = await openSetting(page)
    await expect(theSwitch(page)).toBeChecked()

    // A mail scanner opening the link, more than once.
    for (let i = 0; i < 2; i++) expect((await request.get(`/unsubscribe?token=${token(id)}`)).status()).toBe(200)
    expect((await request.get(`/api/unsubscribe?token=${token(id)}`)).status()).toBe(405)
    await openSetting(page)
    await expect(theSwitch(page)).toBeChecked()

    await page.goto(`/unsubscribe?token=${token(id)}`)
    await expect(page.getByRole('heading', { name: 'Stop voucher emails?' })).toBeVisible()
    await shot(page, 'unsubscribe')
    await page.getByRole('button', { name: 'Unsubscribe from voucher emails' }).click()
    await expect(page.getByRole('heading', { name: 'You are unsubscribed' })).toBeVisible()
    await expect(page).toHaveURL(/\/unsubscribe\?status=done$/)
    await shot(page, 'unsubscribed')
    await openSetting(page)
    await expect(theSwitch(page)).not.toBeChecked()
  })

  test('the account switch saves at once, and one-click unsubscribe turns it off', async ({ page, request }) => {
    await signUp(page, false)
    await openSetting(page)
    await expect(theSwitch(page)).not.toBeChecked()

    await page.route('**/api/account/marketing', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"Could not save that. Please try again."}' }))
    await theSwitch(page).click()
    await expect(page.getByText('Could not save that. Please try again.')).toBeVisible()
    await expect(theSwitch(page)).not.toBeChecked()
    await page.unroute('**/api/account/marketing')

    await theSwitch(page).press('Space')
    await expect(page.getByText('Saved', { exact: true })).toBeVisible()
    await expect(theSwitch(page)).toBeChecked()
    await shot(page, 'account')
    const id = await openSetting(page)
    await expect(theSwitch(page)).toBeChecked()

    // What Gmail sends: no cookies, and no redirect wanted.
    const oneClick = await request.post(`/api/unsubscribe?token=${token(id)}`, { form: { 'List-Unsubscribe': 'One-Click' }, maxRedirects: 0 })
    expect(oneClick.status()).toBe(200)
    await openSetting(page)
    await expect(theSwitch(page)).not.toBeChecked()
  })
})

test('bad and expired links explain what to do, and visitors cannot change a setting', async ({ page, request }) => {
  const id = '11111111-1111-4111-8111-111111111111'
  await page.goto(`/unsubscribe?token=${token(id).slice(0, -3)}`)
  await expect(page.getByRole('heading', { name: 'This link does not work' })).toBeVisible()
  await expect(page.getByRole('button')).toHaveCount(0)
  await page.goto(`/unsubscribe?token=${token(id, -1000)}`)
  await expect(page.getByRole('heading', { name: 'This link has expired' })).toBeVisible()
  await shot(page, 'expired')
  expect((await request.post('/api/unsubscribe', { data: { token: id } })).status()).toBe(400)
  expect((await request.put('/api/account/marketing', { data: { optIn: true } })).status()).toBe(401)
})

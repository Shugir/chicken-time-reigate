import { test, expect, type Page } from '@playwright/test'

/**
 * Point rates on /admin/loyalty, end to end against the local stack, nothing stubbed. Needs a
 * local staff login with Loyalty and Promotions access. Puts the rates back when it finishes.
 */
const EMAIL = process.env.E2E_ADMIN_EMAIL
const PASSWORD = process.env.E2E_ADMIN_PASSWORD

async function expectNoOverflow(page: Page) {
  const box = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
  expect(box[0], 'no horizontal page scroll').toBeLessThanOrEqual(box[1])
}

test.describe('Loyalty point rates', () => {
  test.skip(!EMAIL || !PASSWORD, 'needs E2E_ADMIN_EMAIL / E2E_ADMIN_PASSWORD')

  test('staff change the rates, and customers and new rewards follow', async ({ page }) => {
    await page.goto('/sign-in')
    await page.getByLabel(/email/i).first().fill(EMAIL!)
    await page.getByLabel(/password/i).first().fill(PASSWORD!)
    await page.getByRole('button', { name: /sign in/i }).first().click()
    await page.waitForURL((url) => !url.pathname.startsWith('/sign-in'))

    const before = (await (await page.request.get('/api/admin/loyalty/rates')).json()).rates
    try {
      await page.goto('/admin/loyalty')
      const earned = page.getByLabel('Points earned per £1 spent')
      const spent = page.getByLabel('Points deducted per £1 redeemed')
      const save = page.getByRole('button', { name: 'Save rates' })
      await expect(earned).toHaveValue(String(before.points_per_pound_earned))
      await expect(save).toBeDisabled()

      for (const bad of ['0', '-5', '1.5', '']) {
        await earned.fill(bad)
        await expect(page.getByText(/Points earned per £1 must be a whole number/)).toBeVisible()
        await expect(save).toBeDisabled()
      }

      await earned.fill('13')
      await spent.fill('130')
      await expect(page.getByTestId('rates-example')).toHaveText('£20 order = 260 pts; £5 reward = 650 pts')
      await save.click()
      await expect(page.getByText(`Last changed by ${EMAIL}`)).toBeVisible()
      await expect(page.getByText('13 pts per £1 spent · 130 pts = £1 redeemable')).toBeVisible()
      await expectNoOverflow(page)

      const wallet = await (await page.request.get('/api/rewards')).json()
      expect(wallet.rates).toEqual({ points_per_pound_earned: 13, points_per_pound_spent: 130 })
      for (const r of wallet.rewards.filter((x: { discount_type: string }) => x.discount_type === 'flat')) {
        expect(r.points_cost).toBe(Math.ceil(r.discount_value * 130))
      }

      await page.goto('/account/rewards')
      await expect(page.getByText(/Money-off rewards cost 130 points per £1 off/)).toBeVisible()
      await expectNoOverflow(page)

      await page.goto('/admin/promotions')
      await page.getByRole('button', { name: /Add Promotion/ }).first().click()
      await page.getByRole('button', { name: /🎁 Reward/ }).click()
      await page.getByPlaceholder('5.00').fill('4')
      await expect(page.getByText('520 pts', { exact: true })).toBeVisible()
    } finally {
      expect((await page.request.put('/api/admin/loyalty/rates', { data: before })).ok()).toBe(true)
    }
  })
})

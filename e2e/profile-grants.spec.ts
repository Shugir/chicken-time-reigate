import { test, expect } from '@playwright/test'

/**
 * The profile column grants end to end against the local stack, nothing stubbed: a new
 * customer can edit their details, and the same session cannot change its own points.
 */
test('a new customer edits their details but cannot set their own points', async ({ page }) => {
  await page.goto('/sign-up')
  await page.getByLabel('Full name').fill('Grants Tester')
  await page.getByLabel('Phone number').fill('07700 900123')
  await page.getByLabel('Email address').fill(`e2e-grants-${Date.now()}@example.com`)
  await page.getByLabel('Password', { exact: true }).fill('local-e2e-only')
  await page.getByLabel('Confirm password').fill('local-e2e-only')
  const welcomed = page.waitForRequest('**/api/vouchers/welcome')
  await page.getByRole('button', { name: /Create Account/ }).click()
  await welcomed

  try {
    await page.goto('/account?tab=profile')
    const name = page.locator('#profile-name')
    await expect(name).toHaveValue('Grants Tester')
    await name.fill('Grants Edited')
    await page.locator('#profile-address').fill('1 High Street, Reigate')
    const saving = page.waitForRequest((r) => r.url().includes('/rest/v1/profiles') && r.method() === 'POST')
    await page.getByRole('button', { name: 'Save changes' }).click()
    const save = await saving
    expect((await save.response())!.ok()).toBe(true)

    await page.reload()
    await expect(name).toHaveValue('Grants Edited')
    await expect(page.locator('#profile-address')).toHaveValue('1 High Street, Reigate')

    // The same customer, calling the API directly.
    const { apikey, authorization } = await save.allHeaders()
    const { id } = save.postDataJSON()
    const row = `${save.url().split('?')[0]}?id=eq.${id}`
    const headers = { apikey, authorization }
    const refused = await page.request.patch(row, { headers, data: { loyalty_points: 999999 } })
    expect(refused.status()).toBe(403)
    expect((await refused.json()).code).toBe('42501')
    const now = await page.request.get(`${row}&select=loyalty_points`, { headers })
    expect(await now.json()).toEqual([{ loyalty_points: 0 }])
  } finally {
    expect((await page.request.post('/api/account/close')).ok()).toBe(true)
  }
})

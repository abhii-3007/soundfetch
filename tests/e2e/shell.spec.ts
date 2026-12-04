import { expect, test } from '@playwright/test'

test('production pages enforce browser security headers', async ({ page }) => {
  const response = await page.goto('/')
  const headers = response?.headers()
  expect(headers?.['content-security-policy']).toContain("script-src 'self'")
  expect(headers?.['content-security-policy']).toContain(
    "frame-ancestors 'none'",
  )
  expect(headers?.['x-content-type-options']).toBe('nosniff')
  expect(headers?.['referrer-policy']).toBe('no-referrer')
})

test('renders the SoundFetch shell and its current availability', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page).toHaveTitle('SoundFetch')
  await expect(page.getByRole('heading', { name: 'SoundFetch' })).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Authorized downloads' }),
  ).toBeVisible()
})

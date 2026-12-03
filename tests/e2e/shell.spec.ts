import { expect, test } from '@playwright/test'

test('renders the SoundFetch shell and its current availability', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page).toHaveTitle('SoundFetch')
  await expect(page.getByRole('heading', { name: 'SoundFetch' })).toBeVisible()
  await expect(
    page.getByText('Music discovery and downloads are not available yet.'),
  ).toBeVisible()
})

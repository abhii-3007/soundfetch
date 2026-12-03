/// <reference lib="dom" />
import { expect, test } from '@playwright/test'
test('keyboard access, focus restoration and dialog containment', async ({
  page,
}) => {
  await page.goto('/design-system')
  const trigger = page.getByRole('button', { name: 'Open dialog' })
  await trigger.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Recording details' })
  await expect(dialog).toBeVisible()
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab')
    await expect(dialog.locator(':focus')).toHaveCount(1)
  }
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
  await page.getByRole('button', { name: 'Open drawer' }).click()
  const drawer = page.getByRole('dialog', { name: 'Library filters' })
  await drawer.getByRole('button', { name: 'Recently added' }).focus()
  await page.keyboard.press('ArrowDown')
  await expect(
    page.getByRole('menuitem', { name: 'Recently added' }),
  ).toBeFocused()
  await page.keyboard.press('End')
  await expect(
    page.getByRole('menuitem', { name: 'Artist name' }),
  ).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(
    drawer.getByRole('button', { name: 'Artist name' }),
  ).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Open drawer' })).toBeFocused()
})
test('small screen feedback and accessible field states', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await page.goto('/design-system')
  await expect(
    page.getByRole('heading', { name: 'Design system' }),
  ).toBeVisible()
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360)
  await expect(
    page.getByRole('textbox', { name: 'Recording ID' }),
  ).toHaveAccessibleDescription('Enter a recording ID.')
  await expect(page.getByRole('button', { name: 'Saving' })).toBeDisabled()
  await page.getByRole('button', { name: 'Show toast' }).click()
  await expect(page.getByRole('status')).toHaveText('Changes saved')
  await page.getByRole('button', { name: 'Dismiss notification' }).click()
  await expect(page.getByRole('status')).toHaveCount(0)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'SoundFetch' })).toBeVisible()
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360)
})

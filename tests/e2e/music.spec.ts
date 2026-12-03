import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
const track = {
  id: 'track-1',
  title: 'Evening',
  artist: 'Test Ensemble',
  album: 'Sessions',
  durationMs: 121000,
  version: 'Live',
  attribution: 'Test catalog',
  artwork: null,
}
const job = {
  id: 'job-1',
  title: track.title,
  artist: track.artist,
  artwork: null,
  bytes: null,
  format: 'MP3',
  status: 'QUEUED',
  canRetry: false,
  canCancel: true,
  file: null,
}
for (const width of [360, 1280]) {
  test('catalog and accessibility at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 })
    await page.route('**/api/v1/search?**', (route) =>
      route.fulfill({ json: { data: { items: [track], nextCursor: null } } }),
    )
    await page.route('**/api/v1/tracks/track-1/sources', (route) =>
      route.fulfill({
        json: {
          data: [
            {
              id: 'source-1',
              name: 'Test catalog',
              downloadAllowed: true,
              qualities: [192, 320],
              preview: null,
            },
          ],
        },
      }),
    )
    await page.route('**/api/v1/downloads', (route) =>
      route.fulfill({ json: { data: job } }),
    )
    await page.route('**/api/v1/downloads/job-1', (route) =>
      route.fulfill({ json: { data: job } }),
    )
    await page.goto('/')
    const field = page.getByRole('searchbox')
    await expect(field).toBeVisible()
    await page.keyboard.press('Control+k')
    await expect(field).toBeFocused()
    await field.fill('Evening')
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await page.getByRole('button', { name: /Evening/ }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByLabel('MP3 quality').selectOption('320')
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
          .analyze()
      ).violations,
    ).toEqual([])
    await page.getByRole('button', { name: 'Request MP3' }).click()
    await expect(page.getByRole('status')).toContainText('QUEUED')
    await page.keyboard.press('Escape')
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width)
  })
}
test('unavailable endpoints are retryable and Spotify links use track identifiers', async ({
  page,
}) => {
  let requests = 0
  await page.route('**/api/v1/search?**', (route) => {
    requests++
    expect(new URL(route.request().url()).searchParams.get('type')).toBe(
      'spotify',
    )
    return route.fulfill({ status: 503, json: {} })
  })
  await page.goto('/')
  await page
    .getByRole('searchbox')
    .fill('https://open.spotify.com/track/0123456789012345678901')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(
    page.getByText('Service unavailable', { exact: true }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect.poll(() => requests).toBe(2)
})
test('mobile navigation, supporting pages and unknown routes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await page.route('**/api/v1/downloads', (route) =>
    route.fulfill({ json: { data: [] } }),
  )
  for (const [path, heading] of [
    ['/', 'SoundFetch'],
    ['/downloads', 'Downloads'],
    ['/faq', 'FAQ'],
    ['/about', 'About'],
    ['/terms', 'Terms'],
    ['/privacy', 'Privacy'],
    ['/rights', 'Rights & copyright'],
    ['/missing', 'Page not found'],
  ] as const) {
    await page.goto(path)
    await expect(
      page.getByRole('heading', { level: 1, name: heading }),
    ).toBeVisible()
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
          .analyze()
      ).violations,
    ).toEqual([])
  }
})

test('pagination, empty search and clipboard denial', async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        readText: async () => {
          throw new Error('denied')
        },
      },
    }),
  )
  await page.route('**/api/v1/search?**', (route) => {
    const params = new URL(route.request().url()).searchParams
    const data =
      params.get('q') === 'none'
        ? { items: [], nextCursor: null }
        : params.has('cursor')
          ? {
              items: [{ ...track, id: 'two', title: 'Second recording' }],
              nextCursor: null,
            }
          : { items: [track], nextCursor: 'next' }
    return route.fulfill({ json: { data } })
  })
  await page.goto('/search?q=first')
  await page.getByRole('button', { name: 'Load more' }).click()
  await expect(
    page.getByRole('button', { name: /Second recording/ }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Paste from clipboard' }).click()
  await expect(page.getByRole('alert')).toContainText('Paste directly')
  await page.getByRole('button', { name: 'Clear search' }).click()
  await expect(page.getByRole('searchbox')).toHaveValue('')
  await page.getByRole('searchbox').fill('none')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.getByText('No recordings found')).toBeVisible()
})
test('history actions reflect server-confirmed state', async ({ page }) => {
  let items = [{ ...job, status: 'FAILED', canRetry: true, canCancel: false }]
  await page.route('**/api/v1/downloads', (route) =>
    route.fulfill({ json: { data: items } }),
  )
  await page.route('**/api/v1/downloads/job-1/retry', (route) => {
    items = [job]
    return route.fulfill({ json: { data: job } })
  })
  await page.route('**/api/v1/downloads/job-1/cancel', (route) => {
    items = [{ ...job, status: 'CANCELLED', canCancel: false }]
    return route.fulfill({ json: { data: items[0] } })
  })
  await page.route('**/api/v1/downloads/history', (route) => {
    items = []
    return route.fulfill({ json: { data: null } })
  })
  await page.goto('/downloads')
  await page.getByRole('button', { name: 'Retry' }).click()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByText('cancelled', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Clear history' }).click()
  await page.getByRole('button', { name: 'Confirm clear' }).click()
  await expect(page.getByText('No downloads yet')).toBeVisible()
})

import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { originalTone } from '../fixtures/original-tone.js'
test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/sessions', (route) =>
    route.fulfill({
      json: {
        data: { expiresAt: new Date(Date.now() + 86400000).toISOString() },
      },
    }),
  )
})
const track = {
  provider: 'musicbrainz',
  providerTrackId: 'track-1',
  featuredArtists: [],
  isrc: null,
  releaseDate: null,
  sourceUrl:
    'https://musicbrainz.org/recording/f4c13568-6e4a-4cf1-9514-90dc113b41c7',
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
  progress: 0,
  canRetry: false,
  canCancel: true,
  file: null,
}
const ownedSource = {
  id: 'owned_source-1',
  name: 'Test catalog',
  title: track.title,
  artist: track.artist,
  album: track.album,
  version: track.version,
  durationMs: track.durationMs,
  attribution: track.attribution,
  license: 'CC0-1.0',
  sourceUrl: track.sourceUrl,
  match: 'high-confidence',
  confirmationRequired: false,
  format: 'wav',
  downloadAllowed: true,
  canProcess: true,
  qualities: [128, 192],
  preview: null,
}
for (const width of [360, 1280]) {
  test('catalog and accessibility at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 })
    await page.route('**/api/v1/search?**', (route) =>
      route.fulfill({
        json: {
          data: {
            items: [track],
            nextCursor: null,
            partial: false,
            unavailableProviders: [],
          },
        },
      }),
    )
    await page.route('**/api/v1/tracks/track-1/sources', (route) =>
      route.fulfill({
        json: {
          data: { items: [ownedSource], partial: false, jobsAvailable: true },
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
    await page.getByLabel('MP3 quality').selectOption('192')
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
test('Spotify resolution uses its own endpoint and does not send its metadata to catalog search', async ({
  page,
}) => {
  let requests = 0
  const url = 'https://open.spotify.com/track/0123456789012345678901'
  const catalogRequests: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/api/v1/search'))
      catalogRequests.push(request.url())
  })
  await page.route('**/api/v1/tracks/resolve', (route) => {
    requests++
    expect(route.request().method()).toBe('POST')
    expect(route.request().postDataJSON()).toEqual({ url })
    if (requests === 1)
      return route.fulfill({
        status: 503,
        json: {
          error: {
            code: 'SPOTIFY_UNAVAILABLE',
            message: 'Spotify temporarily unavailable.',
          },
        },
      })
    return route.fulfill({
      json: {
        data: {
          provider: 'spotify',
          id: '0123456789012345678901',
          title: 'Identified recording',
          artist: 'Independent artist',
          album: 'Sessions',
          durationMs: 121000,
          artwork: null,
          attribution: { name: 'Spotify', url },
        },
      },
    })
  })
  await page.goto('/')
  await page.getByRole('searchbox').fill(url)
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(
    page.getByText('Service unavailable', { exact: true }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(
    page.getByRole('heading', { name: 'Identified recording' }),
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Open track on Spotify' }),
  ).toHaveAttribute('href', url)
  await page
    .getByRole('link', { name: 'Start a separate catalog search' })
    .click()
  await expect(page.getByRole('searchbox')).toHaveValue('')
  expect(catalogRequests).toEqual([])
})
test('mobile navigation, supporting pages and unknown routes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await page.route('**/api/v1/history', (route) =>
    route.fulfill({ json: { data: { items: [], nextCursor: null } } }),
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
    return route.fulfill({
      json: { data: { ...data, partial: false, unavailableProviders: [] } },
    })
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
  let items = [job]
  await page.route('**/api/v1/history', (route) => {
    if (route.request().method() === 'DELETE') {
      expect(route.request().headers()['x-soundfetch-csrf']).toBe('1')
      items = []
      return route.fulfill({ json: { data: null } })
    }
    return route.fulfill({ json: { data: { items, nextCursor: null } } })
  })
  await page.route('**/api/v1/downloads/job-1/cancel', (route) => {
    items = [{ ...job, status: 'CANCELLED', canCancel: false }]
    return route.fulfill({ json: { data: items[0] } })
  })
  await page.goto('/downloads')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByText('cancelled', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Clear history' }).click()
  await page.getByRole('button', { name: 'Confirm clear' }).click()
  await expect(page.getByText('No downloads yet')).toBeVisible()
})

test('autocomplete waits for typing to settle and offers live suggestions', async ({
  page,
}) => {
  const queries: string[] = []
  await page.route('**/api/v1/search/suggestions?**', (route) => {
    queries.push(new URL(route.request().url()).searchParams.get('q') ?? '')
    return route.fulfill({
      json: {
        data: {
          items: [track],
          nextCursor: null,
          partial: false,
          unavailableProviders: [],
        },
      },
    })
  })
  await page.goto('/')
  const field = page.getByRole('searchbox')
  await field.fill('Eve')
  await field.fill('Evening')
  const list = page.getByRole('list', { name: 'Search suggestions' })
  await expect(
    list.getByRole('button', { name: 'Evening · Test Ensemble' }),
  ).toBeVisible()
  expect(queries).toEqual(['Evening'])
  await field.clear()
  await expect(list).toHaveCount(0)
})

test('a superseded search cannot replace the latest results', async ({
  page,
}) => {
  let releaseSlow = () => {}
  const delayed = new Promise<void>((resolve) => {
    releaseSlow = resolve
  })
  await page.route('**/api/v1/search?**', async (route) => {
    const query = new URL(route.request().url()).searchParams.get('q')
    if (query === 'slow recording') await delayed
    await route.fulfill({
      json: {
        data: {
          items: [
            {
              ...track,
              title:
                query === 'slow recording' ? 'Old result' : 'Current result',
            },
          ],
          nextCursor: null,
          partial: false,
          unavailableProviders: [],
        },
      },
    })
  })
  await page.goto('/search?q=slow+recording')
  try {
    await page.getByRole('searchbox').fill('fast recording')
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await expect(
      page.getByRole('button', { name: /Current result/ }),
    ).toBeVisible()
  } finally {
    releaseSlow()
  }
  await expect(page.getByRole('button', { name: /Old result/ })).toHaveCount(0)
})

test('a possible audio match requires checking the exact recording before download', async ({
  page,
}) => {
  await page.route('**/api/v1/search?**', (route) =>
    route.fulfill({
      json: {
        data: {
          items: [track],
          nextCursor: null,
          partial: false,
          unavailableProviders: [],
        },
      },
    }),
  )
  await page.route('**/api/v1/tracks/track-1/sources', (route) =>
    route.fulfill({
      json: {
        data: {
          partial: false,
          jobsAvailable: false,
          items: [
            {
              id: 'jamendo_12',
              name: 'Jamendo',
              title: 'Evening',
              artist: 'Test Ensemble',
              version: 'Live',
              durationMs: 121000,
              sourceUrl: 'https://www.jamendo.com/track/12',
              attribution: 'Test Ensemble · Jamendo',
              license: 'CC-BY-4.0',
              downloadAllowed: true,
              canProcess: false,
              album: 'Sessions',
              confirmationRequired: true,
              match: 'possible',
              format: 'mp3',
              qualities: [],
              preview: null,
            },
          ],
        },
      },
    }),
  )
  await page.goto('/search?q=Evening')
  await page.getByRole('button', { name: /Evening/ }).click()
  const dialog = page.getByRole('dialog')
  await expect(
    dialog.getByText('Possible match', { exact: true }),
  ).toBeVisible()
  const download = dialog.getByRole('button', { name: 'Download original MP3' })
  await expect(download).toBeDisabled()
  await page.route(
    '**/api/v1/tracks/track-1/sources/jamendo_12/download?confirm=1',
    (route) =>
      route.fulfill({
        status: 403,
        json: {
          error: {
            code: 'DOWNLOAD_DENIED',
            message: 'Permission was revoked.',
          },
        },
      }),
  )
  await dialog
    .getByRole('checkbox', { name: 'This is the recording I want' })
    .check()
  await download.click()
  await expect(dialog.getByRole('alert')).toHaveText('Permission was revoked.')
})

test('starting another preview pauses the first and media errors are recoverable', async ({
  page,
}) => {
  const audio = originalTone(2)
  await page.route('**/api/v1/search?**', (route) =>
    route.fulfill({
      json: {
        data: {
          items: [track],
          nextCursor: null,
          partial: false,
          unavailableProviders: [],
        },
      },
    }),
  )
  await page.route('**/api/v1/tracks/track-1/sources', (route) =>
    route.fulfill({
      json: {
        data: {
          items: [
            {
              ...ownedSource,
              name: 'First catalog',
              preview: '/api/v1/media/first',
            },
            {
              ...ownedSource,
              id: 'owned_second',
              name: 'Second catalog',
              preview: '/api/v1/media/second',
            },
          ],
          jobsAvailable: false,
          partial: false,
        },
      },
    }),
  )
  await page.route('**/api/v1/media/*', (route) =>
    route.fulfill({ status: 200, contentType: 'audio/wav', body: audio }),
  )
  await page.goto('/search?q=Evening')
  await page.getByRole('button', { name: /Evening/ }).click()
  const first = page.getByLabel('Preview from First catalog')
  const second = page.getByLabel('Preview from Second catalog')
  await first.evaluate((node: HTMLAudioElement) => node.play())
  await second.evaluate((node: HTMLAudioElement) => node.play())
  await expect
    .poll(() => first.evaluate((node: HTMLAudioElement) => node.paused))
    .toBe(true)
  await expect
    .poll(() => second.evaluate((node: HTMLAudioElement) => node.paused))
    .toBe(false)
  await second.evaluate((node: HTMLAudioElement) =>
    node.dispatchEvent(new Event('error')),
  )
  await expect(page.getByRole('alert')).toContainText('Preview could not play')
  await page.getByRole('button', { name: 'Retry preview' }).click()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

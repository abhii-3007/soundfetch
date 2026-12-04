import { expect, it, vi } from 'vitest'
import type { Track } from '../packages/shared/src/index.js'
import {
  musicBrainz,
  musicBrainzQuery,
  jamendo,
} from '../apps/api/src/providers/catalogs.js'
import { providerTransport } from '../apps/api/src/providers/transport.js'
import { createSearch } from '../apps/api/src/services/search.js'
import type { MetadataProvider } from '../apps/api/src/providers/metadata.js'
const signal = new AbortController().signal
const cache = { get: async () => null, set: async () => {} }
const track: Track = {
  id: 'musicbrainz_a',
  provider: 'musicbrainz',
  providerTrackId: 'a',
  title: 'Étoile',
  artist: 'Björk',
  featuredArtists: [],
  album: null,
  artwork: null,
  durationMs: 100,
  version: null,
  isrc: 'USABC1234567',
  releaseDate: null,
  sourceUrl: 'https://musicbrainz.org/',
  attribution: 'MusicBrainz',
}
it('discards invalid cached catalog data and reloads from the adapter', async () => {
  const adapter: MetadataProvider = {
    getProviderCapabilities: () => ({
      name: 'musicbrainz',
      minIntervalMs: 1000,
      cacheSeconds: 900,
      downloadableCatalog: false,
    }),
    searchTracks: vi.fn(async () => ({ items: [], nextOffset: null })),
    getTrackDetails: vi.fn(async () => null),
  }
  const invalid = { ...track, artwork: 'https://unapproved.example/image' }
  const service = createSearch([adapter], {
    get: async () => JSON.stringify({ items: [invalid], nextOffset: null }),
    set: async () => {},
  })
  expect(
    (await service.search({ text: 'Étoile' }, 10, null, signal)).items,
  ).toEqual([])
  expect(adapter.searchTracks).toHaveBeenCalledOnce()
})
it('quotes Unicode queries and combines title and artist clauses', () => {
  expect(musicBrainzQuery({ title: 'Étoile "live"', artist: 'Björk' })).toBe(
    'recording:"Étoile \\"live\\"" AND artist:"Björk"',
  )
})
it('validates real provider response shapes, paginates and preserves unknown duration', async () => {
  const fetchJson = vi
    .fn()
    .mockResolvedValueOnce({
      count: 11,
      recordings: [
        {
          id: '14aca2be-0f07-4d08-9f44-533479fa8df1',
          title: 'Étoile',
          'artist-credit': [{ name: 'Björk' }],
        },
      ],
    })
    .mockResolvedValueOnce({ recordings: 'invalid' })
  const adapter = musicBrainz('operator@example.test', fetchJson)
  expect(
    await adapter.searchTracks(
      { text: 'Étoile' },
      { offset: 9, limit: 2 },
      signal,
    ),
  ).toMatchObject({
    nextOffset: 10,
    items: [{ title: 'Étoile', durationMs: null }],
  })
  const request = fetchJson.mock.calls[0]![0] as URL
  expect(request.searchParams.get('offset')).toBe('9')
  await expect(
    adapter.searchTracks({ text: 'Étoile' }, { offset: 10, limit: 2 }, signal),
  ).rejects.toThrow()
})
it('deduplicates matching recordings, keeps remixes and reports partial availability', async () => {
  const adapter: MetadataProvider = {
    getProviderCapabilities: () => ({
      name: 'musicbrainz',
      minIntervalMs: 1000,
      cacheSeconds: 0,
      downloadableCatalog: false,
    }),
    searchTracks: async () => ({
      items: [
        { ...track, id: 'a' },
        { ...track, id: 'b' },
        { ...track, id: 'c', version: 'Remix' },
      ],
      nextOffset: 3,
    }),
    getTrackDetails: async () => track,
  }
  const other = {
    ...adapter,
    getProviderCapabilities: () => ({
      ...adapter.getProviderCapabilities(),
      name: 'jamendo' as const,
    }),
    searchTracks: async () => {
      throw new Error('offline')
    },
  }
  const result = await createSearch([adapter, other], cache).search(
    { text: 'Étoile' },
    10,
    null,
    signal,
  )
  expect(result.items.map((t) => t.id)).toEqual(['a', 'c'])
  expect(result).toMatchObject({
    partial: true,
    unavailableProviders: ['jamendo'],
  })
  expect(
    JSON.parse(Buffer.from(result.nextCursor!, 'base64url').toString()),
  ).toEqual({ musicbrainz: 3 })
})
it('filters out Jamendo tracks without an explicit download permission flag', async () => {
  const result = await jamendo('fixture', 1500, async () => ({
    headers: { status: 'success' },
    results: [
      {
        id: '5',
        name: 'Track',
        artist_name: 'Artist',
        album_name: '',
        duration: 20,
        releasedate: '',
        audiodownload_allowed: false,
      },
    ],
  })).searchTracks({ text: 'Track' }, { offset: 0, limit: 10 }, signal)
  expect(result.items).toEqual([])
})
it('retries bounded timeouts and opens the circuit after repeated upstream failures', async () => {
  const upstream = vi.fn<typeof fetch>(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener(
          'abort',
          () => reject(init.signal?.reason),
          { once: true },
        )
      }),
  )
  const acquire = vi.fn(async () => true)
  const fetchJson = providerTransport(acquire, upstream, 5)
  const url = new URL('https://musicbrainz.org/')
  await expect(fetchJson(url, signal)).rejects.toThrow()
  await expect(fetchJson(url, signal)).rejects.toThrow()
  await expect(fetchJson(url, signal)).rejects.toThrow('cooling down')
  expect(upstream).toHaveBeenCalledTimes(3)
  expect(acquire).toHaveBeenCalledTimes(3)
})
it('never sends a request without a rate slot and stops waiting when aborted', async () => {
  const upstream = vi.fn<typeof fetch>()
  const abort = new AbortController()
  const fetchJson = providerTransport(async () => false, upstream)
  const pending = fetchJson(new URL('https://musicbrainz.org/'), abort.signal)
  abort.abort()
  await expect(pending).rejects.toThrow()
  expect(upstream).not.toHaveBeenCalled()
})

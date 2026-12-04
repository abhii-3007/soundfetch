import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { SearchPage, Track } from '@soundfetch/shared'
import type { MetadataProvider, SearchQuery } from '../providers/metadata.js'
import { ApiError } from '../utilities/errors.js'
import { log } from '../utilities/logger.js'
export interface SearchCache {
  get(key: string): Promise<string | null>
  set(key: string, value: string, ttl: number): Promise<unknown>
}
export const maxOffset = 500
const cachedLabel = z.string().min(1).max(500)
const cachedTrack: z.ZodType<Track> = z
  .strictObject({
    id: z.string().max(128),
    provider: z.enum(['musicbrainz', 'jamendo', 'owned']),
    providerTrackId: z.string().max(128),
    title: cachedLabel,
    artist: cachedLabel,
    featuredArtists: z.array(cachedLabel).max(100),
    album: cachedLabel.nullable(),
    artwork: z
      .string()
      .regex(
        /^https:\/\/coverartarchive\.org\/release\/[0-9a-f-]{36}\/front-250$/i,
      )
      .nullable(),
    durationMs: z.int().nonnegative().nullable(),
    version: cachedLabel.nullable(),
    isrc: z.string().max(12).nullable(),
    releaseDate: z.string().max(10).nullable(),
    sourceUrl: z
      .string()
      .regex(/^https:\/\/musicbrainz\.org\/recording\/[0-9a-f-]{36}$/i),
    attribution: cachedLabel,
  })
  .refine(
    (track) =>
      track.provider === 'musicbrainz' &&
      z.uuid().safeParse(track.providerTrackId).success &&
      track.id === 'musicbrainz_' + track.providerTrackId &&
      track.sourceUrl ===
        'https://musicbrainz.org/recording/' + track.providerTrackId,
  )
const cachedPage = z.strictObject({
  items: z.array(cachedTrack).max(30),
  nextOffset: z.int().nonnegative().nullable(),
})
export const normalized = (s: string) =>
  s.normalize('NFKC').toLowerCase().trim().replace(/\s+/g, ' ')
function identity(track: Track) {
  return track.isrc
    ? 'isrc:' + track.isrc + ':' + normalized(track.version ?? '')
    : track.id
}
function relevance(track: Track, query: SearchQuery) {
  const title = normalized(track.title),
    artist = normalized(track.artist)
  const text = normalized(query.title ?? query.text ?? '')
  const performer = normalized(query.artist ?? query.text ?? '')
  return (
    (text && title === text ? 8 : text && title.startsWith(text) ? 4 : 0) +
    (performer && artist === performer
      ? 6
      : performer && artist.startsWith(performer)
        ? 3
        : 0)
  )
}
export function createSearch(
  providers: MetadataProvider[],
  cache: SearchCache,
) {
  async function cached<T>(
    provider: MetadataProvider,
    request: unknown,
    schema: z.ZodType<T>,
    load: () => Promise<T>,
    signal: AbortSignal,
  ): Promise<T> {
    const { name, cacheSeconds } = provider.getProviderCapabilities()
    const key =
      'metadata-v1-' +
      createHash('sha256')
        .update(JSON.stringify([name, request]))
        .digest('hex')
    if (cacheSeconds && name === 'musicbrainz') {
      try {
        const item = await cache.get(key)
        if (item !== null) {
          signal.throwIfAborted()
          if (Buffer.byteLength(item) > 1024 * 1024)
            throw new Error('Catalog cache entry exceeds size limit')
          return schema.parse(JSON.parse(item))
        }
      } catch {
        log('info', 'search_cache_read_failed', { provider: name })
      }
    }
    signal.throwIfAborted()
    const result = await load()
    signal.throwIfAborted()
    if (cacheSeconds && name === 'musicbrainz')
      try {
        await cache.set(key, JSON.stringify(result), cacheSeconds)
      } catch {
        log('info', 'search_cache_write_failed', { provider: name })
      }
    return result
  }
  return {
    async search(
      query: SearchQuery,
      limit: number,
      cursor: Partial<Record<Track['provider'], number>> | null,
      signal: AbortSignal,
    ): Promise<SearchPage> {
      const selected = providers.filter(
        (p) =>
          !cursor || cursor[p.getProviderCapabilities().name] !== undefined,
      )
      if (!providers.length)
        throw new ApiError(
          503,
          'CATALOG_UNAVAILABLE',
          'No catalog is configured.',
        )
      const pageSize = Math.floor(limit / Math.max(1, selected.length))
      const pages = await Promise.allSettled(
        selected.map((provider) => {
          const offset = cursor?.[provider.getProviderCapabilities().name] ?? 0
          const pagination = { offset, limit: pageSize }
          return cached(
            provider,
            [query, pagination],
            cachedPage,
            () => provider.searchTracks(query, pagination, signal),
            signal,
          )
        }),
      )
      signal.throwIfAborted()
      const items: Track[] = []
      const unavailableProviders: Track['provider'][] = []
      const next: Partial<Record<Track['provider'], number>> = {}
      pages.forEach((page, index) => {
        const provider = selected[index]!.getProviderCapabilities().name
        if (page.status === 'rejected') {
          unavailableProviders.push(provider)
          log('info', 'catalog_provider_unavailable', { provider })
          return
        }
        items.push(...page.value.items)
        if (
          page.value.nextOffset !== null &&
          page.value.nextOffset <= maxOffset
        )
          next[provider] = page.value.nextOffset
      })
      if (selected.length && unavailableProviders.length === selected.length)
        throw new ApiError(
          503,
          'CATALOG_UNAVAILABLE',
          'Music catalogs are temporarily unavailable.',
        )
      const unique = new Map<string, Track>()
      const ids = new Set<string>()
      for (const item of items.sort(
        (a, b) => relevance(b, query) - relevance(a, query),
      )) {
        const key = identity(item)
        if (!ids.has(item.id) && !unique.has(key)) {
          unique.set(key, item)
          ids.add(item.id)
        }
      }
      return {
        items: [...unique.values()],
        partial: unavailableProviders.length > 0,
        unavailableProviders,
        nextCursor: Object.keys(next).length
          ? Buffer.from(JSON.stringify(next)).toString('base64url')
          : null,
      }
    },
    async details(
      providerName: Track['provider'],
      id: string,
      signal: AbortSignal,
    ) {
      const provider = providers.find(
        (p) => p.getProviderCapabilities().name === providerName,
      )
      if (!provider)
        throw new ApiError(404, 'TRACK_NOT_FOUND', 'Recording not found.')
      try {
        const item = await cached(
          provider,
          ['track', id],
          cachedTrack
            .nullable()
            .refine(
              (recording) => !recording || recording.providerTrackId === id,
            ),
          () => provider.getTrackDetails(id, signal),
          signal,
        )
        if (item) return item
      } catch {
        signal.throwIfAborted()
        throw new ApiError(
          503,
          'CATALOG_UNAVAILABLE',
          'The recording catalog is temporarily unavailable.',
        )
      }
      throw new ApiError(404, 'TRACK_NOT_FOUND', 'Recording not found.')
    },
  }
}
export type SearchService = ReturnType<typeof createSearch>

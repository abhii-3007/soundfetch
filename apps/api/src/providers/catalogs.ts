import { z } from 'zod'
import type { Track } from '@soundfetch/shared'
import type { FetchJson, MetadataProvider, SearchQuery } from './metadata.js'
const uuid = z.uuid()
const name = z.string().trim().min(1).max(500)
const isrc = z.string().regex(/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/)
const credits = z.array(z.object({ name })).min(1).max(100)
const recording = z.object({
  id: uuid,
  title: name,
  'artist-credit': credits,
  length: z.int().nonnegative().nullish(),
  disambiguation: z.string().max(500).optional(),
  'first-release-date': z.string().max(10).nullish(),
  isrcs: z.array(z.string()).optional(),
  releases: z.array(z.object({ id: uuid, title: name })).optional(),
})
const quoted = (value: string) => '"' + value.replace(/["\\]/g, '\\$&') + '"'
export function musicBrainzQuery(query: SearchQuery) {
  const terms = []
  if (query.text)
    terms.push(
      '(recording:' +
        quoted(query.text) +
        ' OR artist:' +
        quoted(query.text) +
        ')',
    )
  if (query.title) terms.push('recording:' + quoted(query.title))
  if (query.artist) terms.push('artist:' + quoted(query.artist))
  return terms.join(' AND ')
}
function mbTrack(row: z.infer<typeof recording>): Track {
  const release = row.releases?.[0]
  return {
    id: 'musicbrainz_' + row.id,
    provider: 'musicbrainz',
    providerTrackId: row.id,
    title: row.title,
    artist: row['artist-credit'][0]!.name,
    featuredArtists: row['artist-credit'].slice(1).map((a) => a.name),
    album: release?.title ?? null,
    artwork: release
      ? 'https://coverartarchive.org/release/' + release.id + '/front-250'
      : null,
    durationMs: row.length ?? null,
    version: row.disambiguation || null,
    isrc: row.isrcs?.find((code) => isrc.safeParse(code).success) ?? null,
    releaseDate: row['first-release-date'] || null,
    sourceUrl: 'https://musicbrainz.org/recording/' + row.id,
    attribution: 'MusicBrainz',
  }
}
export function musicBrainz(
  contact: string,
  fetchJson: FetchJson,
): MetadataProvider {
  const url = new URL('https://musicbrainz.org/ws/2/recording')
  const headers = { 'User-Agent': 'SoundFetch/0.1.0 (' + contact + ')' }
  return {
    getProviderCapabilities: () => ({
      name: 'musicbrainz',
      minIntervalMs: 1100,
      cacheSeconds: 900,
      downloadableCatalog: false,
    }),
    async searchTracks(query, { offset, limit }, signal) {
      const request = new URL(url)
      request.search = new URLSearchParams({
        fmt: 'json',
        query: musicBrainzQuery(query),
        offset: String(offset),
        limit: String(limit),
      }).toString()
      const page = z
        .object({
          count: z.int().nonnegative(),
          recordings: z.array(recording).max(30),
        })
        .parse(await fetchJson(request, signal, headers))
      return {
        items: page.recordings.map(mbTrack),
        nextOffset:
          page.recordings.length && offset + page.recordings.length < page.count
            ? offset + page.recordings.length
            : null,
      }
    },
    async getTrackDetails(id, signal) {
      const request = new URL(url.href + '/' + uuid.parse(id))
      request.search = new URLSearchParams({
        fmt: 'json',
        inc: 'artist-credits+releases+isrcs',
      }).toString()
      const result = await fetchJson(request, signal, headers)
      return result === null ? null : mbTrack(recording.parse(result))
    },
  }
}
const jamendoId = z.string().regex(/^\d{1,16}$/)
const jamTrack = z.object({
  id: jamendoId,
  name,
  artist_name: name,
  album_name: z.string().max(500),
  duration: z.int().nonnegative().max(86400),
  releasedate: z.string().max(10),
  audiodownload_allowed: z.unknown(),
})
function fromJamendo(row: z.infer<typeof jamTrack>): Track {
  return {
    id: 'jamendo_' + row.id,
    provider: 'jamendo',
    providerTrackId: row.id,
    title: row.name,
    artist: row.artist_name,
    featuredArtists: [],
    album: row.album_name || null,
    artwork: null,
    durationMs: row.duration * 1000,
    version: null,
    isrc: null,
    releaseDate: row.releasedate || null,
    sourceUrl: 'https://www.jamendo.com/track/' + row.id,
    attribution: 'Jamendo',
  }
}
export function jamendo(
  clientId: string,
  minIntervalMs: number,
  fetchJson: FetchJson,
): MetadataProvider {
  async function tracks(params: Record<string, string>, signal: AbortSignal) {
    const url = new URL('https://api.jamendo.com/v3.0/tracks/')
    url.search = new URLSearchParams({
      ...params,
      format: 'json',
      client_id: clientId,
    }).toString()
    return z
      .object({
        headers: z.object({ status: z.literal('success') }),
        results: z.array(jamTrack).max(30),
      })
      .parse(await fetchJson(url, signal)).results
  }
  return {
    getProviderCapabilities: () => ({
      name: 'jamendo',
      minIntervalMs,
      cacheSeconds: 0,
      downloadableCatalog: true,
    }),
    async searchTracks(query, { offset, limit }, signal) {
      const params: Record<string, string> = {
        offset: String(offset),
        limit: String(limit),
        type: 'single albumtrack',
      }
      if (query.text) params.search = query.text
      if (query.title) params.namesearch = query.title
      if (query.artist) params.artist_name = query.artist
      const rows = await tracks(params, signal)
      return {
        items: rows
          .filter((r) => r.audiodownload_allowed === true)
          .map(fromJamendo),
        nextOffset: rows.length === limit ? offset + rows.length : null,
      }
    },
    async getTrackDetails(id, signal) {
      const row = (
        await tracks(
          { id: jamendoId.parse(id), limit: '1', type: 'single albumtrack' },
          signal,
        )
      )[0]
      return row?.audiodownload_allowed === true ? fromJamendo(row) : null
    },
  }
}

import { expect, it, vi } from 'vitest'
import type { Track } from '../packages/shared/src/index.js'
import {
  matchRecording,
  defaultMatchThresholds,
} from '../apps/api/src/services/recording-match.js'
import { createAudioSources } from '../apps/api/src/services/audio-sources.js'
import { jamendoAudio } from '../apps/api/src/providers/jamendo-audio.js'
import { jamendo } from '../apps/api/src/providers/catalogs.js'
const signal = new AbortController().signal
const track: Track = {
  id: 'owned_reference',
  provider: 'owned',
  providerTrackId: 'reference',
  title: 'Étoile',
  artist: 'Ari',
  featuredArtists: ['Bea'],
  album: 'Vol. II',
  artwork: null,
  durationMs: 200000,
  version: null,
  isrc: null,
  releaseDate: null,
  sourceUrl: '/api/v1/tracks/owned_reference',
  attribution: 'Owned',
}
it('keeps ambiguous songs as possible matches and accepts reliable matching identity', () => {
  const candidate = { ...track, id: 'jamendo_12', title: 'Etoile' }
  expect(matchRecording(track, candidate).category).toBe('possible')
  expect(matchRecording(track, track).category).toBe('high-confidence')
  expect(
    matchRecording(track, candidate, { high: 98, possible: 98 }).category,
  ).toBe('unrelated')
})
it.each([
  { artist: 'Someone else' },
  { version: 'live' },
  { version: 'karaoke' },
  { version: 'acoustic' },
  { version: 'cover' },
  { version: 'remix' },
  { version: 'sped-up' },
  { title: 'Étoile (cover)' },
  { durationMs: 183000 },
])('rejects a different recording %j', (difference) => {
  expect(matchRecording(track, { ...track, ...difference }).category).toBe(
    'unrelated',
  )
})
it('honors conflicting recording identifiers and keeps conflicting featured credits out of high confidence', () => {
  const identified = { ...track, isrc: 'USABC1234567' }
  expect(
    matchRecording(identified, { ...identified, isrc: 'USABC1234568' })
      .category,
  ).toBe('unrelated')
  expect(
    matchRecording(identified, {
      ...identified,
      featuredArtists: ['Another artist'],
    }).category,
  ).toBe('possible')
})
const approvedRow = {
  id: '12',
  audiodownload_allowed: true,
  license_ccurl: 'https://creativecommons.org/licenses/by/4.0/',
  audiodownload: 'https://prod-1.storage.jamendo.com/download/track/12/mp32/',
}
const response = (row: object) => ({
  headers: { status: 'success' },
  results: [row],
})
it.each([
  { audiodownload_allowed: undefined },
  { audiodownload_allowed: 'true' },
  { audiodownload_allowed: false },
  { license_ccurl: 'https://creativecommons.org/licenses/by-nc/4.0/' },
  {
    audiodownload:
      'https://prod-1.storage.jamendo.com.example/download/track/12/mp32/',
  },
  {
    audiodownload: 'https://prod-1.storage.jamendo.com/download/track/13/mp32/',
  },
])(
  'denies ambiguous rights and unexpected download destinations %j',
  async (change) => {
    const fetchJson = async () => response({ ...approvedRow, ...change })
    const adapter = jamendoAudio(
      jamendo('test', 1500, fetchJson),
      'test',
      fetchJson,
    )
    expect(await adapter.checkDownloadPermission('12', signal)).toBe(false)
    expect(await adapter.getAuthorizedDownload('12', signal)).toBeNull()
  },
)
it('revalidates the download flag and refuses a newly revoked Jamendo grant', async () => {
  const fetchJson = vi
    .fn()
    .mockResolvedValueOnce(response(approvedRow))
    .mockResolvedValueOnce(
      response({ ...approvedRow, audiodownload_allowed: false }),
    )
  const adapter = jamendoAudio(
    jamendo('test', 1500, fetchJson),
    'test',
    fetchJson,
  )
  expect(await adapter.getLicenseInformation('12', signal)).toMatchObject({
    download: true,
    storage: false,
  })
  expect(await adapter.getAuthorizedDownload('12', signal)).toBeNull()
  expect(fetchJson).toHaveBeenCalledTimes(2)
})
it('reports provider failures and requires explicit confirmation before authorizing a possible match', async () => {
  const fetchJson = async () => {
    throw new Error('offline')
  }
  const base = jamendoAudio(jamendo('test', 1500, fetchJson), 'test', fetchJson)
  const candidate = { ...track, id: 'jamendo_12', provider: 'jamendo' as const }
  const authorize = vi.fn(async () => null)
  const adapter = {
    ...base,
    getTrackDetails: async () => ({
      id: '12',
      track: candidate,
      format: 'mp3' as const,
    }),
    getAuthorizedDownload: authorize,
  }
  const service = createAudioSources(
    { details: async () => track },
    [adapter],
    defaultMatchThresholds,
  )
  await expect(service.discover(track.id, signal)).rejects.toMatchObject({
    status: 503,
  })
  await expect(
    service.download(track.id, 'jamendo_12', false, signal),
  ).rejects.toMatchObject({ status: 409 })
  expect(authorize).not.toHaveBeenCalled()
  await expect(
    service.download(track.id, 'jamendo_12', true, signal),
  ).rejects.toMatchObject({ status: 403 })
})

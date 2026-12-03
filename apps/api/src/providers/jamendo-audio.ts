import { z } from 'zod'
import type { AudioSourceProvider, AudioLicense } from './audio.js'
import type { FetchJson, MetadataProvider } from './metadata.js'
const host = 'prod-1.storage.jamendo.com'
const rightsRow = z.object({
  id: z.string(),
  audiodownload_allowed: z.unknown(),
  license_ccurl: z.string().optional(),
  audiodownload: z.string().optional(),
})
export function jamendoAudio(
  metadata: MetadataProvider,
  clientId: string,
  fetchJson: FetchJson,
): AudioSourceProvider {
  const recording = (
    track: Awaited<ReturnType<MetadataProvider['getTrackDetails']>>,
  ) =>
    track ? { id: track.providerTrackId, track, format: 'mp3' as const } : null
  async function inspect(id: string, signal: AbortSignal) {
    if (!/^\d{1,16}$/.test(id)) return null
    const endpoint = new URL('https://api.jamendo.com/v3.0/tracks/')
    endpoint.search = new URLSearchParams({
      client_id: clientId,
      id,
      limit: '1',
      type: 'single albumtrack',
      audiodlformat: 'mp32',
      format: 'json',
    }).toString()
    const { results } = z
      .object({
        headers: z.object({ status: z.literal('success') }),
        results: z.array(rightsRow).max(1),
      })
      .parse(await fetchJson(endpoint, signal))
    const row = results[0]
    if (
      !row ||
      row.id !== id ||
      row.audiodownload_allowed !== true ||
      !row.audiodownload
    )
      return null
    const license = URL.parse(row.license_ccurl ?? '')
    const supported =
      license &&
      /^https?:\/\/creativecommons\.org\/(?:licenses\/by\/4\.0|publicdomain\/zero\/1\.0)\/$/.test(
        license.href,
      )
    const url = URL.parse(row.audiodownload)
    if (
      !supported ||
      !url ||
      url.href !== 'https://' + host + '/download/track/' + id + '/mp32/'
    )
      return null
    return {
      url: url.href,
      reference: license.href.replace(/^http:/, 'https:'),
    }
  }
  return {
    getCapabilities: () => ({
      name: 'jamendo',
      apiHosts: ['api.jamendo.com'],
      downloadHosts: [host],
      formats: ['mp3'],
      requiresDownloadPermission: true,
      redistribution: false,
      transcoding: false,
      storage: false,
      attributionRequired: true,
      minIntervalMs: metadata.getProviderCapabilities().minIntervalMs,
      territories: ['*'],
    }),
    async searchTracks(query, page, signal) {
      const { items } = await metadata.searchTracks(query, page, signal)
      return items.map((track) => ({
        id: track.providerTrackId,
        track,
        format: 'mp3',
      }))
    },
    async getTrackDetails(id, signal) {
      return recording(await metadata.getTrackDetails(id, signal))
    },
    async checkDownloadPermission(id, signal) {
      return !!(await inspect(id, signal))
    },
    async getAuthorizedDownload(id, signal) {
      const entry = await inspect(id, signal)
      return entry ? { kind: 'redirect', url: entry.url, format: 'mp3' } : null
    },
    async getLicenseInformation(id, signal): Promise<AudioLicense | null> {
      const entry = await inspect(id, signal)
      return entry
        ? {
            reference: entry.reference,
            attribution:
              'Jamendo · Credit the recording artist and include the original source and license links.',
            download: true,
            redistribution: false,
            transcoding: false,
            storage: false,
            territories: ['*'],
          }
        : null
    },
  }
}

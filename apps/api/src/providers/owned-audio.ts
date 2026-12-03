import { realpath, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { Track, AudioFormat } from '@soundfetch/shared'
import type { AudioSourceProvider } from './audio.js'
import type { MetadataProvider, SearchQuery, Pagination } from './metadata.js'

export interface OwnedAsset {
  id: string
  filename: string
  track: Track
  licenses: readonly {
    id?: string
    reference: string
    provenance: string
    territories: readonly string[]
    download: boolean
    preview?: boolean
    transcoding: boolean
    revoked: boolean
  }[]
}
export interface OwnedCatalog {
  search(
    query: SearchQuery,
    pagination: Pagination,
  ): Promise<{ tracks: Track[]; assets: OwnedAsset[] }>
  track(id: string): Promise<Track | null>
  asset(id: string): Promise<OwnedAsset | null>
}
const licensed = new Set([
  'CC0-1.0',
  'CC-BY-4.0',
  'LicenseRef-SoundFetch-Owned',
])
function formatOf(filename: string): AudioFormat | undefined {
  return /^[0-9a-f-]{36}\.(mp3|wav)$/i.exec(filename)?.[1]?.toLowerCase() as
    AudioFormat | undefined
}
export function ownedCatalog(repository: OwnedCatalog, root: string) {
  const metadata: MetadataProvider = {
    getProviderCapabilities: () => ({
      name: 'owned',
      minIntervalMs: 0,
      cacheSeconds: 0,
      downloadableCatalog: true,
    }),
    async searchTracks(query, page, signal) {
      signal.throwIfAborted()
      const { tracks } = await repository.search(query, page)
      return {
        items: tracks,
        nextOffset:
          tracks.length === page.limit ? page.offset + tracks.length : null,
      }
    },
    getTrackDetails: (id, signal) => {
      signal.throwIfAborted()
      return repository.track(id)
    },
  }
  async function inspect(
    id: string,
    signal: AbortSignal,
    licenseId?: string,
    processing = false,
    preview = false,
  ) {
    signal.throwIfAborted()
    const asset = await repository.asset(id)
    if (!asset) return null
    const license = asset.licenses.find(
      (row) =>
        licensed.has(row.reference) &&
        (!licenseId || row.id === licenseId) &&
        (!processing ||
          formatOf(asset.filename) === 'mp3' ||
          row.transcoding) &&
        row.provenance.trim() &&
        (preview ? row.preview === true : row.download) &&
        !row.revoked &&
        row.territories.includes('*'),
    )
    return { asset, license }
  }
  async function localFile(filename: string, signal: AbortSignal) {
    const format = formatOf(filename)
    if (!format) return null
    try {
      const folder = await realpath(root)
      const path = await realpath(join(folder, filename))
      if (
        path !== join(folder, filename) ||
        dirname(path) !== folder ||
        !(await stat(path)).isFile()
      )
        return null
      signal.throwIfAborted()
      return { kind: 'file' as const, path, format }
    } catch (error) {
      signal.throwIfAborted()
      if (
        error instanceof Error &&
        'code' in error &&
        ['ENOENT', 'ENOTDIR'].includes(String(error.code))
      )
        return null
      throw error
    }
  }
  async function authorize(id: string, signal: AbortSignal) {
    const current = await inspect(id, signal)
    return current?.license ? localFile(current.asset.filename, signal) : null
  }
  async function authorizeProcessing(
    id: string,
    signal: AbortSignal,
    licenseId?: string,
  ) {
    const current = await inspect(id, signal, licenseId, true)
    if (!current?.license?.id) return null
    const file = await localFile(current.asset.filename, signal)
    if (!file) return null
    return { ...file, licenseId: current.license.id }
  }
  const audio: AudioSourceProvider = {
    getCapabilities: () => ({
      name: 'owned',
      apiHosts: [],
      downloadHosts: [],
      formats: ['mp3', 'wav'],
      requiresDownloadPermission: true,
      redistribution: true,
      transcoding: true,
      storage: true,
      attributionRequired: true,
      minIntervalMs: 0,
      territories: ['*'],
    }),
    async searchTracks(query, page, signal) {
      signal.throwIfAborted()
      const { assets } = await repository.search(query, page)
      return assets.flatMap((a) => {
        const format = formatOf(a.filename)
        return format ? [{ id: a.id, track: a.track, format }] : []
      })
    },
    async getTrackDetails(id, signal) {
      signal.throwIfAborted()
      const asset = await repository.asset(id)
      const format = asset && formatOf(asset.filename)
      return asset && format ? { id, track: asset.track, format } : null
    },
    async checkDownloadPermission(id, signal) {
      return !!(await authorize(id, signal))
    },
    getAuthorizedDownload: authorize,
    async getAuthorizedPreview(id, signal) {
      const current = await inspect(id, signal, undefined, false, true)
      if (!current?.license || !formatOf(current.asset.filename)) return null
      const folder = await realpath(root)
      const expected = join(
        folder,
        current.asset.filename.slice(0, -4) + '.preview.mp3',
      )
      try {
        const path = await realpath(expected)
        if (path !== expected) return null
        const file = await stat(path)
        signal.throwIfAborted()
        return file.isFile() && file.size > 0 && file.size <= 2 * 1024 * 1024
          ? { path }
          : null
      } catch (error) {
        signal.throwIfAborted()
        if (
          error instanceof Error &&
          'code' in error &&
          error.code === 'ENOENT'
        )
          return null
        throw error
      }
    },
    async getLicenseInformation(id, signal) {
      const processing = await inspect(id, signal, undefined, true)
      const current = processing?.license
        ? processing
        : await inspect(id, signal)
      if (!current?.license) return null
      const { asset, license } = current
      if (!(await localFile(asset.filename, signal))) return null
      return {
        reference: license.reference,
        attribution:
          asset.track.title +
          ' — ' +
          asset.track.artist +
          ' (' +
          license.reference +
          ')',
        download: true,
        redistribution: true,
        transcoding: license.transcoding,
        storage: true,
        territories: license.territories,
      }
    },
  }
  return { metadata, audio, authorizeProcessing }
}

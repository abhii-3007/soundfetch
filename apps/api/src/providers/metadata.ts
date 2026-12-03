import type { Track } from '@soundfetch/shared'
export interface SearchQuery {
  text?: string | undefined
  title?: string | undefined
  artist?: string | undefined
}
export interface Pagination {
  offset: number
  limit: number
}
export interface ProviderPage {
  items: Track[]
  nextOffset: number | null
}
export interface MetadataProvider {
  searchTracks(
    query: SearchQuery,
    pagination: Pagination,
    signal: AbortSignal,
  ): Promise<ProviderPage>
  getTrackDetails(id: string, signal: AbortSignal): Promise<Track | null>
  getProviderCapabilities(): {
    name: Track['provider']
    minIntervalMs: number
    cacheSeconds: number
    downloadableCatalog: boolean
  }
}
export type FetchJson = (
  url: URL,
  signal: AbortSignal,
  headers?: Record<string, string>,
) => Promise<unknown>

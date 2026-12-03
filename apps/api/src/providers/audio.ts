import type { AudioFormat, Track } from '@soundfetch/shared'
import type { SearchQuery, Pagination } from './metadata.js'

export interface AudioRecording {
  id: string
  track: Track
  format: AudioFormat
}
export interface AudioLicense {
  reference: string
  attribution: string
  download: boolean
  redistribution: boolean
  transcoding: boolean
  storage: boolean
  territories: readonly string[]
}
export interface AudioCapabilities {
  name: string
  apiHosts: readonly string[]
  downloadHosts: readonly string[]
  formats: readonly AudioFormat[]
  requiresDownloadPermission: boolean
  redistribution: boolean
  transcoding: boolean
  storage: boolean
  attributionRequired: boolean
  minIntervalMs: number
  territories: readonly string[]
}
export type AuthorizedDownload =
  | { kind: 'file'; path: string; format: AudioFormat }
  | { kind: 'redirect'; url: string; format: AudioFormat }
export interface AudioSourceProvider {
  searchTracks(
    query: SearchQuery,
    pagination: Pagination,
    signal: AbortSignal,
  ): Promise<AudioRecording[]>
  getTrackDetails(
    id: string,
    signal: AbortSignal,
  ): Promise<AudioRecording | null>
  getCapabilities(): AudioCapabilities
  checkDownloadPermission(id: string, signal: AbortSignal): Promise<boolean>
  getAuthorizedDownload(
    id: string,
    signal: AbortSignal,
  ): Promise<AuthorizedDownload | null>
  getLicenseInformation(
    id: string,
    signal: AbortSignal,
  ): Promise<AudioLicense | null>
  getAuthorizedPreview?(
    id: string,
    signal: AbortSignal,
  ): Promise<{ path: string } | null>
}

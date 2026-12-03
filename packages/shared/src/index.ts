export interface HealthResponse {
  status: 'ok'
}
export interface Track {
  id: string
  provider: 'musicbrainz' | 'jamendo' | 'owned'
  providerTrackId: string
  title: string
  artist: string
  featuredArtists: string[]
  album: string | null
  artwork: string | null
  durationMs: number | null
  version: string | null
  isrc: string | null
  releaseDate: string | null
  sourceUrl: string
  attribution: string
}

export interface SearchPage {
  items: Track[]
  nextCursor: string | null
  partial: boolean
  unavailableProviders: Track['provider'][]
}

export type MatchCategory = 'high-confidence' | 'possible' | 'unrelated'
export type AudioFormat = 'mp3' | 'wav'

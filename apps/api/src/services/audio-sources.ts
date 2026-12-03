import type { Track } from '@soundfetch/shared'
import type { AudioSourceProvider, AudioRecording } from '../providers/audio.js'
import { ApiError } from '../utilities/errors.js'
import { log } from '../utilities/logger.js'
import { matchRecording, type MatchThresholds } from './recording-match.js'
import type { SearchService } from './search.js'
import { outputBitrates } from './download-options.js'

export function createAudioSources(
  search: Pick<SearchService, 'details'>,
  providers: AudioSourceProvider[],
  thresholds: MatchThresholds,
) {
  async function reference(id: string, signal: AbortSignal) {
    const [provider, key] = id.split('_') as [Track['provider'], string]
    return search.details(provider, key, signal)
  }
  return {
    async discover(id: string, signal: AbortSignal) {
      const track = await reference(id, signal)
      const settled = await Promise.allSettled(
        providers.map(async (provider) => {
          const capabilities = provider.getCapabilities()
          const candidates =
            track.provider === 'jamendo' && capabilities.name === 'jamendo'
              ? [{ id: track.providerTrackId, track, format: 'mp3' as const }]
              : await provider.searchTracks(
                  { title: track.title, artist: track.artist },
                  { offset: 0, limit: 8 },
                  signal,
                )
          const matches = candidates
            .map((candidate) => ({
              candidate,
              match: matchRecording(track, candidate.track, thresholds),
            }))
            .filter(({ match }) => match.category !== 'unrelated')
            .sort((a, b) => b.match.score - a.match.score)
          const results = []
          for (const { candidate, match } of matches.slice(
            0,
            capabilities.name === 'jamendo' ? 1 : 8,
          )) {
            const license = await provider.getLicenseInformation(
              candidate.id,
              signal,
            )
            const preview = await provider.getAuthorizedPreview?.(
              candidate.id,
              signal,
            )
            results.push({
              id: capabilities.name + '_' + candidate.id,
              name: candidate.track.attribution,
              title: candidate.track.title,
              artist: candidate.track.artist,
              album: candidate.track.album,
              version: candidate.track.version,
              durationMs: candidate.track.durationMs,
              sourceUrl: candidate.track.sourceUrl,
              attribution: license?.attribution ?? candidate.track.attribution,
              license: license?.reference ?? null,
              downloadAllowed: license?.download === true,
              canProcess: !!(
                license?.download &&
                license.storage &&
                license.redistribution &&
                (candidate.format === 'mp3' || license.transcoding)
              ),
              confirmationRequired: match.category === 'possible',
              match: match.category,
              confidence: match.score,
              format: candidate.format,
              qualities:
                capabilities.name === 'owned' &&
                candidate.format === 'wav' &&
                license?.transcoding
                  ? [...outputBitrates]
                  : [],
              preview: preview ? '/api/v1/media/owned_' + candidate.id : null,
            })
          }
          return results
        }),
      )
      signal.throwIfAborted()
      const failed = settled.filter(
        (result) => result.status === 'rejected',
      ).length
      if (failed) log('info', 'audio_provider_unavailable', { count: failed })
      if (failed && failed === providers.length)
        throw new ApiError(
          503,
          'SOURCES_UNAVAILABLE',
          'Audio sources are temporarily unavailable.',
        )
      return {
        items: settled
          .flatMap((result) =>
            result.status === 'fulfilled' ? result.value : [],
          )
          .sort((a, b) => b.confidence - a.confidence),
        partial: failed > 0,
      }
    },
    async preview(assetId: string, signal: AbortSignal) {
      const provider = providers.find(
        (item) => item.getCapabilities().name === 'owned',
      )
      const grant = await provider?.getAuthorizedPreview?.(assetId, signal)
      if (!grant)
        throw new ApiError(
          404,
          'PREVIEW_UNAVAILABLE',
          'Preview is unavailable.',
        )
      return grant
    },
    async download(
      id: string,
      sourceId: string,
      confirmed: boolean,
      signal: AbortSignal,
    ) {
      const [name, assetId] = sourceId.split('_') as [string, string]
      const provider = providers.find(
        (item) => item.getCapabilities().name === name,
      )
      if (!provider)
        throw new ApiError(404, 'SOURCE_NOT_FOUND', 'Audio source not found.')
      const track = await reference(id, signal)
      let candidate: AudioRecording | null
      try {
        candidate = await provider.getTrackDetails(assetId, signal)
      } catch {
        signal.throwIfAborted()
        throw new ApiError(
          503,
          'SOURCES_UNAVAILABLE',
          'Audio source is temporarily unavailable.',
        )
      }
      const match =
        candidate && matchRecording(track, candidate.track, thresholds)
      if (!match || match.category === 'unrelated')
        throw new ApiError(
          404,
          'SOURCE_NOT_FOUND',
          'Audio source does not match this recording.',
        )
      if (match.category === 'possible' && !confirmed)
        throw new ApiError(
          409,
          'MATCH_CONFIRMATION_REQUIRED',
          'Confirm the recording before downloading.',
        )
      const grant = await provider
        .getAuthorizedDownload(assetId, signal)
        .catch(() => {
          signal.throwIfAborted()
          throw new ApiError(
            503,
            'SOURCES_UNAVAILABLE',
            'Audio source is temporarily unavailable.',
          )
        })
      signal.throwIfAborted()
      if (!grant)
        throw new ApiError(
          403,
          'DOWNLOAD_DENIED',
          'This source is not currently available for download.',
        )
      const capabilities = provider.getCapabilities()
      const destination =
        grant.kind === 'redirect' ? URL.parse(grant.url) : null
      if (
        !capabilities.formats.includes(grant.format) ||
        (grant.kind === 'redirect' &&
          (!destination ||
            destination.protocol !== 'https:' ||
            destination.port ||
            destination.username ||
            destination.password ||
            !capabilities.downloadHosts.includes(destination.hostname)))
      )
        throw new ApiError(
          403,
          'DOWNLOAD_DENIED',
          'This source is not currently available for download.',
        )
      return grant
    },
  }
}
export type AudioSourceService = ReturnType<typeof createAudioSources>

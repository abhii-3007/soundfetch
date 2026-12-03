import { z } from 'zod'
import { ApiError } from '../utilities/errors.js'

export const spotifyId = z.string().regex(/^[A-Za-z0-9]{22}$/)
const unsupported = () =>
  new ApiError(
    400,
    'SPOTIFY_UNSUPPORTED_LINK',
    'Use a canonical Spotify track link.',
  )

export function parseSpotifyTrack(input: unknown): string {
  if (
    typeof input !== 'string' ||
    !input.length ||
    input.length > 512 ||
    /[\s\\\p{Cc}]/u.test(input)
  )
    throw new ApiError(
      400,
      'SPOTIFY_INVALID_URL',
      'Enter a valid Spotify track link of up to 512 characters.',
    )

  if (input.startsWith('spotify:')) {
    const uri = /^spotify:track:([A-Za-z0-9]{22})$/.exec(input)
    if (uri?.[1]) return uri[1]
    throw unsupported()
  }
  const url = URL.parse(input)
  if (!url)
    throw new ApiError(
      400,
      'SPOTIFY_INVALID_URL',
      'Enter a valid Spotify track link.',
    )
  if (
    url.protocol !== 'https:' ||
    url.hostname !== 'open.spotify.com' ||
    url.port ||
    url.username ||
    url.password
  )
    throw unsupported()

  // Compare the original path as well to reject dot-segment normalization and empty userinfo.
  const link =
    /^https:\/\/open\.spotify\.com(?::443)?(\/track\/([A-Za-z0-9]{22})\/?)(?:\?[^#]*)?(?:#.*)?$/i.exec(
      input,
    )
  if (
    !link?.[2] ||
    link[1] !== url.pathname ||
    !url.pathname.startsWith('/track/')
  )
    throw unsupported()
  return spotifyId.parse(link[2])
}

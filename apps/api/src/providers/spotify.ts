import { z } from 'zod'
import { ApiError } from '../utilities/errors.js'
import { log } from '../utilities/logger.js'
import { spotifyId } from '../validators/spotify.js'
import { boundedJson, providerFetch, type ProviderFetcher } from './outbound.js'

export interface SpotifyRateGate {
  reserve(): Promise<number>
  backoff(seconds: number): Promise<unknown>
}

export class SpotifyRateLimit extends ApiError {
  constructor(readonly retryAfter: number) {
    super(
      429,
      'SPOTIFY_RATE_LIMITED',
      'Spotify identification is rate limited. Try again later.',
    )
  }
}

const tokenSchema = z.object({
  access_token: z
    .string()
    .min(1)
    .max(8192)
    .regex(/^[A-Za-z0-9._~+/=-]+$/),
  token_type: z.string().regex(/^bearer$/i),
  expires_in: z.int().positive().max(86400),
})
const label = z.string().trim().min(1).max(500)
const trackSchema = z.object({
  id: spotifyId,
  type: z.literal('track'),
  name: label,
  artists: z
    .array(z.object({ name: label }))
    .min(1)
    .max(50),
  album: z.object({
    name: label,
    images: z.array(z.object({ url: z.string().max(2048) })).max(20),
  }),
  duration_ms: z.int().nonnegative(),
  explicit: z.boolean().optional(),
  linked_from: z.object({ id: spotifyId }).optional(),
})

function unavailable() {
  return new ApiError(
    503,
    'SPOTIFY_UNAVAILABLE',
    'Spotify identification is temporarily unavailable.',
  )
}

export function createSpotifyClient(
  credentials: { clientId: string; clientSecret: string; market: string },
  rateGate: SpotifyRateGate,
  fetcher: ProviderFetcher = providerFetch,
) {
  let access: { value: string; expiresAt: number } | undefined
  let refreshing: Promise<NonNullable<typeof access>> | undefined
  let blockedUntil = 0

  async function send(
    url: string | URL,
    init: RequestInit,
    signal?: AbortSignal,
  ) {
    const timeout = AbortSignal.timeout(2500)
    try {
      return await fetcher(url, {
        ...init,
        redirect: 'error',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      })
    } catch {
      signal?.throwIfAborted()
      throw unavailable()
    }
  }

  async function read(response: Response) {
    try {
      return await boundedJson(response, 128 * 1024)
    } catch {
      throw unavailable()
    }
  }

  async function rejectResponse(
    response: Response,
    endpoint: 'token' | 'track',
  ) {
    if (response.ok) return
    await response.body?.cancel()
    if (response.status === 429) {
      const header = response.headers.get('Retry-After') ?? ''
      const delay = /^\d{1,9}$/.test(header) ? Math.max(1, Number(header)) : 30
      blockedUntil = Math.max(blockedUntil, Date.now() + delay * 1000)
      try {
        await rateGate.backoff(delay)
      } catch {
        log('info', 'spotify_shared_backoff_unavailable')
      }
      throw new SpotifyRateLimit(delay)
    }
    if (endpoint === 'track' && response.status === 404)
      throw new ApiError(
        404,
        'SPOTIFY_TRACK_NOT_FOUND',
        'This recording is unavailable on Spotify in the configured market.',
      )
    if (endpoint === 'track' && response.status === 401)
      throw new ApiError(
        503,
        'SPOTIFY_TOKEN_REJECTED',
        'Spotify authentication could not be renewed.',
      )
    if ([400, 401, 403].includes(response.status))
      throw new ApiError(
        503,
        'SPOTIFY_ACCESS_DENIED',
        'Spotify has not granted access for this application.',
      )
    throw unavailable()
  }

  async function requestToken() {
    const basic = Buffer.from(
      credentials.clientId + ':' + credentials.clientSecret,
    ).toString('base64')
    const response = await send('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + basic,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ grant_type: 'client_credentials' }),
    })
    await rejectResponse(response, 'token')
    const parsed = tokenSchema.safeParse(await read(response))
    if (!parsed.success) throw unavailable()
    const { access_token, expires_in } = parsed.data
    return {
      value: access_token,
      expiresAt:
        Date.now() + expires_in * 1000 - Math.min(30000, expires_in * 200),
    }
  }

  async function token() {
    if (access && Date.now() < access.expiresAt) return access
    refreshing ??= requestToken()
      .then((value) => {
        access = value
        return value
      })
      .finally(() => {
        refreshing = undefined
      })
    return refreshing
  }

  return async (id: string, signal: AbortSignal) => {
    const url = new URL(
      'https://api.spotify.com/v1/tracks/' + spotifyId.parse(id),
    )
    url.searchParams.set('market', credentials.market)
    signal.throwIfAborted()
    const wait = Math.ceil((blockedUntil - Date.now()) / 1000)
    if (wait > 0) throw new SpotifyRateLimit(wait)
    const reserved = await rateGate.reserve().catch(() => {
      throw unavailable()
    })
    if (reserved > 0) throw new SpotifyRateLimit(reserved)
    let current = await token()
    signal.throwIfAborted()
    let response = await send(
      url,
      {
        headers: {
          Authorization: 'Bearer ' + current.value,
          Accept: 'application/json',
        },
      },
      signal,
    )
    if (response.status === 401) {
      await response.body?.cancel()
      if (access === current) access = undefined
      current = await token()
      signal.throwIfAborted()
      response = await send(
        url,
        {
          headers: {
            Authorization: 'Bearer ' + current.value,
            Accept: 'application/json',
          },
        },
        signal,
      )
      if (response.status === 401 && access === current) access = undefined
    }
    await rejectResponse(response, 'track')
    const result = trackSchema.safeParse(await read(response))
    if (
      !result.success ||
      (result.data.id !== id && result.data.linked_from?.id !== id)
    )
      throw unavailable()
    const track = result.data
    return {
      provider: 'spotify' as const,
      id: track.id,
      title: track.name,
      artist: track.artists.map((artist) => artist.name).join(', '),
      album: track.album.name,
      durationMs: track.duration_ms,
      explicit: track.explicit,
      artwork:
        track.album.images.find((image) =>
          /^https:\/\/i\.scdn\.co\/image\/[a-fA-F0-9]+$/.test(image.url),
        )?.url ?? null,
      attribution: {
        name: 'Spotify',
        url: 'https://open.spotify.com/track/' + track.id,
      },
    }
  }
}
export type SpotifyClient = ReturnType<typeof createSpotifyClient>

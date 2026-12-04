import { Router } from 'express'
import { z } from 'zod'
import type { ApiConfig } from '../config/env.js'
import { ApiError } from '../utilities/errors.js'
import { parseSpotifyTrack } from '../validators/spotify.js'
import { SpotifyRateLimit, type SpotifyClient } from '../providers/spotify.js'

const request = z.strictObject({ url: z.string().min(1).max(512) })
export function spotifyRoutes(config: ApiConfig, resolve?: SpotifyClient) {
  const router = Router()
  router.post('/tracks/resolve', async (req, res) => {
    if (
      config.SPOTIFY_RESOLVE_ENABLED !== 'true' ||
      config.SPOTIFY_ACCESS_VERIFIED !== 'true'
    )
      throw new ApiError(
        503,
        'SPOTIFY_DISABLED',
        'Spotify track identification is disabled.',
      )
    if (!config.SPOTIFY_CLIENT_ID || !config.SPOTIFY_CLIENT_SECRET)
      throw new ApiError(
        503,
        'SPOTIFY_CREDENTIALS_MISSING',
        'Spotify credentials are not configured.',
      )
    if (!config.SPOTIFY_MARKET || !resolve)
      throw new ApiError(
        503,
        'SPOTIFY_UNAVAILABLE',
        'Spotify identification is not configured for this deployment.',
      )
    const parsed = request.safeParse(req.body)
    if (!parsed.success)
      throw new ApiError(
        400,
        'SPOTIFY_INVALID_URL',
        'Provide a Spotify track link in the url field.',
      )
    const id = parseSpotifyTrack(parsed.data.url)
    const signal = res.locals.signal as AbortSignal
    try {
      const data = await resolve(id, signal)
      if (!signal.aborted) res.json({ data, requestId: res.locals.requestId })
    } catch (error) {
      if (signal.aborted) return
      if (error instanceof SpotifyRateLimit)
        res.set('Retry-After', String(error.retryAfter))
      throw error
    }
  })
  return router
}

import { Router } from 'express'
import { z } from 'zod'
import { ApiError } from '../utilities/errors.js'
import { maxOffset, type SearchService } from '../services/search.js'
const text = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(/[^\p{C}]/u)
  .refine((s) => !/\p{Cc}/u.test(s))
const requestSchema = z
  .strictObject({
    q: text.optional(),
    title: text.optional(),
    artist: text.optional(),
    type: z.enum(['song', 'spotify']).optional(),
    limit: z
      .string()
      .regex(/^\d{1,2}$/)
      .transform(Number)
      .pipe(z.number().min(2).max(30))
      .optional(),
    cursor: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,100}$/)
      .optional(),
  })
  .refine((q) => !!(q.q || q.title || q.artist))
const offsets = z.partialRecord(
  z.enum(['musicbrainz', 'jamendo', 'owned']),
  z.int().min(0).max(maxOffset),
)
function cursor(value: string | undefined) {
  if (!value) return null
  try {
    return offsets.parse(
      JSON.parse(Buffer.from(value, 'base64url').toString('utf8')),
    )
  } catch {
    throw new ApiError(400, 'INVALID_CURSOR', 'Invalid search cursor.')
  }
}
export const trustedTrackId = z.union([
  z.templateLiteral(['musicbrainz_', z.uuid()]),
  z.string().regex(/^jamendo_\d{1,16}$/),
  z.templateLiteral(['owned_', z.uuid()]),
])
export function searchRoutes(search: SearchService) {
  const router = Router()
  router.get(['/search', '/search/suggestions'], async (req, res) => {
    const parsed = requestSchema.safeParse(req.query)
    if (!parsed.success)
      throw new ApiError(
        400,
        'INVALID_SEARCH',
        'Enter a search term and valid pagination options.',
      )
    const { q, title, artist, type, limit, cursor: next } = parsed.data
    if (type === 'spotify')
      throw new ApiError(
        400,
        'PROVIDER_DISABLED',
        'Spotify search is unavailable. Search by song title or artist.',
      )
    const suggestions = req.path.endsWith('/suggestions')
    const signal = res.locals.signal as AbortSignal
    const page = await search.search(
      { text: q, title, artist },
      suggestions ? 6 : (limit ?? 20),
      suggestions ? null : cursor(next),
      signal,
    )
    if (!signal.aborted)
      res.json({
        data: suggestions ? { ...page, nextCursor: null } : page,
        requestId: res.locals.requestId,
      })
  })
  router.get('/tracks/:id', async (req, res) => {
    const result = trustedTrackId.safeParse(req.params.id)
    if (!result.success)
      throw new ApiError(400, 'INVALID_TRACK', 'Invalid recording ID.')
    const [provider, id] = result.data.split('_') as [
      'musicbrainz' | 'jamendo' | 'owned',
      string,
    ]
    const signal = res.locals.signal as AbortSignal
    const data = await search.details(provider, id, signal)
    if (!signal.aborted) res.json({ data, requestId: res.locals.requestId })
  })
  return router
}

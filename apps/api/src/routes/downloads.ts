import { Router, type RequestHandler } from 'express'
import { z } from 'zod'
import { trustedTrackId } from './search.js'
import type { Downloads } from '../services/downloads.js'
import { outputBitrates } from '../services/download-options.js'
import { ApiError } from '../utilities/errors.js'
import type { ApiConfig } from '../config/env.js'
import { readSessionCookie, type Sessions } from '../services/sessions.js'
const request = z.strictObject({
  trackId: trustedTrackId,
  sourceId: z.templateLiteral(['owned_', z.uuid()]),
  format: z.literal('mp3'),
  quality: z.union([
    z.literal(outputBitrates[0]),
    z.literal(outputBitrates[1]),
  ]),
  confirmed: z.boolean().default(false),
})
const historyQuery = z.strictObject({
  limit: z
    .string()
    .regex(/^[1-9]\d?$/)
    .transform(Number)
    .pipe(z.number().max(50))
    .optional(),
  cursor: z
    .string()
    .regex(/^\d{13}_[0-9a-f-]{36}$/)
    .optional(),
})
export function downloadRoutes(
  config: ApiConfig,
  service: Downloads,
  sessions: Sessions,
  allowSession: (address: string) => Promise<boolean>,
) {
  const router = Router()
  const secure = config.NODE_ENV === 'production'
  const cookieName = secure ? '__Host-soundfetch_session' : 'soundfetch_session'
  const protect: RequestHandler = (req, _res, next) => {
    const site = req.get('Sec-Fetch-Site')
    const origin = req.get('Origin')
    if (site && !['same-origin', 'none'].includes(site))
      throw new ApiError(
        403,
        'ORIGIN_DENIED',
        'Use the same origin as SoundFetch.',
      )
    if (
      !['GET', 'HEAD'].includes(req.method) &&
      (!origin ||
        !config.CORS_ORIGINS.includes(origin) ||
        URL.parse(origin)?.host !== req.get('Host') ||
        req.get('X-SoundFetch-CSRF') !== '1')
    )
      throw new ApiError(
        403,
        'CSRF_DENIED',
        'A same-origin request with the CSRF header is required.',
      )
    next()
  }
  router.use(['/sessions', '/downloads', '/history'], protect)
  router.post('/sessions', async (req, res) => {
    const result = await sessions.establish(
      readSessionCookie(req.headers.cookie, cookieName),
      () => allowSession(req.ip ?? 'unknown'),
    )
    if (result.token)
      res.cookie(cookieName, result.token, {
        httpOnly: true,
        secure,
        sameSite: 'lax',
        path: '/',
        expires: result.expiresAt,
      })
    res.status(result.created ? 201 : 200).json({
      data: { expiresAt: result.expiresAt },
      requestId: res.locals.requestId,
    })
  })
  router.use(['/downloads', '/history'], async (req, res, next) => {
    res.locals.downloadSession = await sessions.authenticate(
      readSessionCookie(req.headers.cookie, cookieName),
    )
    next()
  })
  router.post('/downloads', async (req, res) => {
    const input = request.safeParse(req.body)
    const key = z
      .string()
      .regex(/^[A-Za-z0-9_-]{16,100}$/)
      .safeParse(req.header('Idempotency-Key'))
    if (!input.success || !key.success)
      throw new ApiError(
        400,
        'INVALID_DOWNLOAD',
        'Provide an owned source, supported format and rate, and an idempotency key.',
      )
    const signal = res.locals.signal as AbortSignal
    const data = await service.create(
      res.locals.downloadSession,
      { ...input.data, bitrate: input.data.quality, key: key.data },
      signal,
    )
    if (!signal.aborted)
      res.status(202).json({ data, requestId: res.locals.requestId })
  })
  router.get('/downloads', async (_req, res) => {
    res.json({
      data: (await service.history(res.locals.downloadSession, 50)).items,
      requestId: res.locals.requestId,
    })
  })
  router.delete('/downloads/history', async (_req, res) => {
    await service.clearHistory(res.locals.downloadSession)
    res.json({ data: null, requestId: res.locals.requestId })
  })
  router.get('/history', async (req, res) => {
    const query = historyQuery.safeParse(req.query)
    if (!query.success)
      throw new ApiError(
        400,
        'INVALID_HISTORY_QUERY',
        'Invalid history pagination.',
      )
    const { limit = 20, cursor } = query.data
    const id = cursor && z.uuid().safeParse(cursor.slice(14))
    if (id && !id.success)
      throw new ApiError(
        400,
        'INVALID_HISTORY_QUERY',
        'Invalid history cursor.',
      )
    const before =
      id && cursor
        ? { id: id.data, createdAt: new Date(Number(cursor.slice(0, 13))) }
        : undefined
    res.json({
      data: await service.history(res.locals.downloadSession, limit, before),
      requestId: res.locals.requestId,
    })
  })
  router.delete('/history/:id', async (req, res) => {
    await service.clearHistory(
      res.locals.downloadSession,
      parseId(req.params.id),
    )
    res.json({ data: null, requestId: res.locals.requestId })
  })
  router.delete('/history', async (_req, res) => {
    await service.clearHistory(res.locals.downloadSession)
    res.json({ data: null, requestId: res.locals.requestId })
  })
  router.get('/downloads/:jobId', async (req, res) => {
    const data = await service.status(
      res.locals.downloadSession,
      parseId(req.params.jobId),
    )
    res.json({ data, requestId: res.locals.requestId })
  })
  router.get('/downloads/:jobId/file', async (req, res) => {
    const signal = res.locals.signal as AbortSignal
    const data = await service.file(
      res.locals.downloadSession,
      parseId(req.params.jobId),
      signal,
    )
    if (!signal.aborted) res.json({ data, requestId: res.locals.requestId })
  })
  router.post('/downloads/:jobId/cancel', async (req, res) => {
    const data = await service.cancel(
      res.locals.downloadSession,
      parseId(req.params.jobId),
    )
    res.json({ data, requestId: res.locals.requestId })
  })
  return router
}
function parseId(value: unknown) {
  const result = z.uuid().safeParse(value)
  if (!result.success) throw new ApiError(400, 'INVALID_JOB', 'Invalid job ID.')
  return result.data
}

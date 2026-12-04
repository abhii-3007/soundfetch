import { Router } from 'express'
import { z } from 'zod'
import { ApiError } from '../utilities/errors.js'
import { trustedTrackId } from './search.js'
import type { AudioSourceService } from '../services/audio-sources.js'
import { sendCatalogFile } from '../utilities/catalog-file.js'

const sourceId = z.union([
  z.templateLiteral(['owned_', z.uuid()]),
  z.string().regex(/^jamendo_\d{1,16}$/),
])
export function audioSourceRoutes(
  service: AudioSourceService,
  allowLocal = true,
  jobsAvailable = false,
) {
  const router = Router()
  router.get('/tracks/:id/sources', async (req, res) => {
    const id = trustedTrackId.safeParse(req.params.id)
    if (!id.success)
      throw new ApiError(400, 'INVALID_TRACK', 'Invalid recording ID.')
    const signal = res.locals.signal as AbortSignal
    const data = await service.discover(id.data, signal)
    if (!signal.aborted)
      res.json({
        data: { ...data, jobsAvailable },
        requestId: res.locals.requestId,
      })
  })
  router.get('/media/:sourceId', async (req, res) => {
    const source = z
      .templateLiteral(['owned_', z.uuid()])
      .safeParse(req.params.sourceId)
    if (!source.success)
      throw new ApiError(404, 'PREVIEW_UNAVAILABLE', 'Preview is unavailable.')
    const signal = res.locals.signal as AbortSignal
    const { path } = await service.preview(source.data.slice(6), signal)
    if (signal.aborted) return
    await sendCatalogFile(
      req,
      res,
      path,
      { mime: 'audio/mpeg', maxBytes: 2 * 1024 * 1024 },
      signal,
    )
  })
  router.get('/tracks/:id/sources/:sourceId/download', async (req, res) => {
    const id = trustedTrackId.safeParse(req.params.id)
    const source = sourceId.safeParse(req.params.sourceId)
    const query = z
      .strictObject({ confirm: z.literal('1').optional() })
      .safeParse(req.query)
    if (!id.success || !source.success || !query.success)
      throw new ApiError(400, 'INVALID_SOURCE', 'Invalid audio selection.')
    if (!allowLocal && source.data.startsWith('owned_'))
      throw new ApiError(
        403,
        'DOWNLOAD_SESSION_REQUIRED',
        'Use an authenticated download job for this source.',
      )
    const signal = res.locals.signal as AbortSignal
    const grant = await service.download(
      id.data,
      source.data,
      query.data.confirm === '1',
      signal,
    )
    if (signal.aborted) return
    if (grant.kind === 'redirect') {
      res.vary('Accept')
      if (req.header('Accept') === 'application/json') {
        res.json({ data: { url: grant.url }, requestId: res.locals.requestId })
        return
      }
      res.set('Referrer-Policy', 'no-referrer').redirect(303, grant.url)
      return
    }
    if (req.header('Accept') === 'application/json')
      throw new ApiError(
        403,
        'DOWNLOAD_SESSION_REQUIRED',
        'Use an authenticated download job for this source.',
      )
    await sendCatalogFile(
      req,
      res,
      grant.path,
      {
        attachment: 'soundfetch.' + grant.format,
        mime: grant.format === 'wav' ? 'audio/wav' : 'audio/mpeg',
        maxBytes: 40 * 1024 * 1024,
      },
      signal,
    )
  })
  return router
}

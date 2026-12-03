import type { RequestHandler } from 'express'
import type { HealthService } from '../services/health.js'
import { ApiError } from '../utilities/errors.js'
export const health: RequestHandler = (_request, response) => {
  response.json({
    data: { status: 'ok' },
    requestId: response.locals.requestId,
  })
}
export function readiness(service: HealthService): RequestHandler {
  return async (_request, response) => {
    const ready = await service.ready()
    if (response.writableEnded || response.destroyed) return
    if (!ready) throw new ApiError(503, 'NOT_READY', 'Service is unavailable')
    response.json({
      data: { status: 'ready' },
      requestId: response.locals.requestId,
    })
  }
}

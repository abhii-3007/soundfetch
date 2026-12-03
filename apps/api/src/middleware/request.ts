import { randomUUID } from 'node:crypto'
import type { RequestHandler } from 'express'
import type { ApiConfig } from '../config/env.js'
import { ApiError } from '../utilities/errors.js'
import { log } from '../utilities/logger.js'
export function requestContext(timeout: number): RequestHandler {
  return (request, response, next) => {
    response.locals.requestId = randomUUID()
    response
      .set('X-Request-ID', response.locals.requestId as string)
      .set('Cache-Control', 'no-store')
    const start = performance.now()
    const controller = new AbortController()
    response.locals.signal = controller.signal
    const timer = setTimeout(() => {
      controller.abort()
      next(new ApiError(504, 'REQUEST_TIMEOUT', 'Request deadline exceeded'))
    }, timeout)
    timer.unref()
    response.once('close', () => {
      clearTimeout(timer)
      controller.abort()
    })
    response.once('finish', () => {
      clearTimeout(timer)
      log('info', 'request_completed', {
        requestId: response.locals.requestId,
        method: request.method,
        status: response.statusCode,
        durationMs: Math.round(performance.now() - start),
      })
    })
    next()
  }
}
export function cors(config: ApiConfig): RequestHandler {
  return (request, response, next) => {
    response.vary('Origin')
    const origin = request.headers.origin
    if (origin && !config.CORS_ORIGINS.includes(origin)) {
      next(new ApiError(403, 'ORIGIN_DENIED', 'Origin is not allowed'))
      return
    }
    if (origin)
      response
        .set('Access-Control-Allow-Origin', origin)
        .set('Access-Control-Expose-Headers', 'X-Request-ID')
    if (request.method === 'OPTIONS') {
      if (
        /^\/api\/v1\/(?:sessions|downloads|history)(?:\/|$)/i.test(request.path)
      ) {
        next(
          new ApiError(
            403,
            'PREFLIGHT_DENIED',
            'Session routes require a same-origin client.',
          ),
        )
        return
      }
      const method = request.header('Access-Control-Request-Method')
      const methods =
        request.path === '/api/v1/tracks/resolve' ? ['POST'] : ['GET', 'HEAD']
      const headers = (request.header('Access-Control-Request-Headers') ?? '')
        .split(',')
        .map((v) => v.trim().toLowerCase())
        .filter(Boolean)
      if (
        !origin ||
        !method ||
        !methods.includes(method) ||
        headers.some(
          (v) =>
            !['content-type', 'authorization', 'idempotency-key'].includes(v),
        )
      ) {
        next(new ApiError(403, 'PREFLIGHT_DENIED', 'Preflight is not allowed'))
        return
      }
      response
        .set('Access-Control-Allow-Methods', methods.join(', '))
        .set(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization, Idempotency-Key',
        )
        .status(204)
        .end()
      return
    }
    next()
  }
}

import type { ErrorRequestHandler } from 'express'
import { ApiError } from '../utilities/errors.js'
import { log } from '../utilities/logger.js'
export const errorHandler: ErrorRequestHandler = (
  error: unknown,
  _request,
  response,
  _next,
) => {
  void _next
  if (response.headersSent || response.destroyed) {
    response.destroy()
    return
  }
  let failure = new ApiError(
    500,
    'INTERNAL_ERROR',
    'An internal error occurred',
  )
  if (error instanceof ApiError) failure = error
  else if (error && typeof error === 'object' && 'type' in error) {
    if (error.type === 'entity.too.large')
      failure = new ApiError(
        413,
        'BODY_TOO_LARGE',
        'Request body exceeds the limit',
      )
    if (error.type === 'entity.parse.failed')
      failure = new ApiError(400, 'INVALID_JSON', 'Invalid JSON body')
    if (error.type === 'encoding.unsupported')
      failure = new ApiError(
        415,
        'UNSUPPORTED_ENCODING',
        'Unsupported content encoding',
      )
  }
  log('error', 'request_failed', {
    requestId: response.locals.requestId,
    code: failure.code,
    status: failure.status,
  })
  response.status(failure.status).json({
    error: { code: failure.code, message: failure.message },
    requestId: response.locals.requestId,
  })
}

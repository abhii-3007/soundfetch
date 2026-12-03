import express from 'express'
import helmet from 'helmet'
import type { ApiConfig } from './config/env.js'
import { cors, requestContext } from './middleware/request.js'
import { errorHandler } from './middleware/errors.js'
import { apiRoutes } from './routes/index.js'
import type { HealthService } from './services/health.js'
import { ApiError } from './utilities/errors.js'
export function createApp(config: ApiConfig, health: HealthService) {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', false)
  app.use(helmet())
  app.use(requestContext(config.REQUEST_TIMEOUT_MS))
  app.use(cors(config))
  app.use(
    express.json({
      limit: config.BODY_LIMIT_BYTES,
      strict: true,
      inflate: false,
    }),
  )
  app.get('/healthz', (_request, response) => {
    response.json({ status: 'ok' })
  })
  app.use('/api/v1', apiRoutes(health))
  app.use((_request, _response, next) =>
    next(new ApiError(404, 'NOT_FOUND', 'Not found')),
  )
  app.use(errorHandler)
  return app
}

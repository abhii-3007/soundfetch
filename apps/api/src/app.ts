import express from 'express'
import helmet from 'helmet'
import type { ApiConfig } from './config/env.js'
import { cors, requestContext } from './middleware/request.js'
import { errorHandler } from './middleware/errors.js'
import { apiRoutes } from './routes/index.js'
import type { HealthService } from './services/health.js'
import { ApiError } from './utilities/errors.js'
import { searchRoutes } from './routes/search.js'
import type { SearchService } from './services/search.js'
import { spotifyRoutes } from './routes/spotify.js'
import type { SpotifyClient } from './providers/spotify.js'
import { audioSourceRoutes } from './routes/audio-sources.js'
import type { AudioSourceService } from './services/audio-sources.js'
import { downloadRoutes } from './routes/downloads.js'
import type { Downloads } from './services/downloads.js'
import type { Sessions } from './services/sessions.js'
export function createApp(
  config: ApiConfig,
  health: HealthService,
  search?: SearchService,
  spotify?: SpotifyClient,
  audio?: AudioSourceService,
  downloads?: {
    service: Downloads
    sessions: Sessions
    allowSession: (key: string) => Promise<boolean>
  },
) {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', false)
  app.use(helmet({ xFrameOptions: { action: 'deny' } }))
  app.use(requestContext(config.REQUEST_TIMEOUT_MS))
  app.use(cors(config))
  app.use((req, _res, next) => {
    if (
      Object.keys(req.query).length &&
      !/^\/api\/v1\/(?:search(?:\/suggestions)?|history|tracks\/[^/]+\/sources\/[^/]+\/download)\/?$/i.test(
        req.path,
      )
    )
      throw new ApiError(400, 'INVALID_QUERY', 'Unexpected query parameters.')
    next()
  })
  app.use(
    express.json({
      limit: config.BODY_LIMIT_BYTES,
      strict: true,
      inflate: false,
    }),
  )
  app.use((req, _res, next) => {
    if (
      req.body !== undefined &&
      !(
        req.method === 'POST' &&
        /^\/api\/v1\/(?:downloads|tracks\/resolve)\/?$/i.test(req.path)
      )
    )
      throw new ApiError(
        400,
        'UNEXPECTED_BODY',
        'This route does not accept a request body.',
      )
    next()
  })
  app.get('/healthz', (_request, response) => {
    response.json({ status: 'ok' })
  })
  app.use('/api/v1', apiRoutes(health))
  app.use('/api/v1', spotifyRoutes(config, spotify))
  if (search) app.use('/api/v1', searchRoutes(search))
  if (audio)
    app.use(
      '/api/v1',
      audioSourceRoutes(
        audio,
        !downloads && config.NODE_ENV !== 'production',
        !!downloads,
      ),
    )
  if (downloads)
    app.use(
      '/api/v1',
      downloadRoutes(
        config,
        downloads.service,
        downloads.sessions,
        downloads.allowSession,
      ),
    )
  app.use((_request, _response, next) =>
    next(new ApiError(404, 'NOT_FOUND', 'Not found')),
  )
  app.use(errorHandler)
  return app
}

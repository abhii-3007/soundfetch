import type { HealthResponse } from '@soundfetch/shared'
import express from 'express'
import helmet from 'helmet'

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  app.use(helmet())

  app.get('/healthz', (_request, response) => {
    const health: HealthResponse = { status: 'ok' }
    response.set('Cache-Control', 'no-store').json(health)
  })

  app.use((_request, response) => {
    response.status(404).json({ error: 'Not found' })
  })

  return app
}

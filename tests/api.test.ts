import request from 'supertest'
import { describe, expect, it } from 'vitest'
import { createApp } from '../apps/api/src/app.js'
import { readApiConfig } from '../apps/api/src/config.js'

describe('API scaffold', () => {
  it('returns a liveness signal with security headers', async () => {
    await request(createApp())
      .get('/healthz')
      .expect(200, { status: 'ok' })
      .expect('Cache-Control', 'no-store')
      .expect('X-Content-Type-Options', 'nosniff')
      .expect(({ headers }) => expect(headers).not.toHaveProperty('x-powered-by'))
  })

  it('returns JSON for unknown routes', async () => {
    await request(createApp()).get('/unknown').expect(404, { error: 'Not found' })
  })

  it('defaults to a loopback listener and rejects invalid ports', () => {
    expect(readApiConfig({})).toEqual({ API_HOST: '127.0.0.1', API_PORT: 3000 })
    expect(() => readApiConfig({ API_PORT: '65536' })).toThrow('API_PORT')
  })
})

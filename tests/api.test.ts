import { once } from 'node:events'
import { createServer, type Server } from 'node:http'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../apps/api/src/app.js'
import { readApiConfig } from '../apps/api/src/config.js'
import { createHealthService } from '../apps/api/src/services/health.js'
import { createSearch } from '../apps/api/src/services/search.js'

const env = {
  DATABASE_URL: 'postgresql://localhost/test',
  REDIS_URL: 'redis://localhost:6379',
}

describe('API scaffold', () => {
  let server: Server

  beforeAll(async () => {
    server = createServer(
      createApp(
        readApiConfig(env),
        createHealthService({
          database: async () => true,
          redis: async () => true,
        }),
        createSearch([], { get: async () => null, set: async () => {} }),
      ),
    ).listen(0, '127.0.0.1')
    await once(server, 'listening')
  })

  afterAll(async () => {
    if (server?.listening) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()))
      })
    }
  })

  it('returns a liveness signal with security headers', async () => {
    await request(server)
      .get('/healthz')
      .expect(200, { status: 'ok' })
      .expect('Cache-Control', 'no-store')
      .expect('X-Content-Type-Options', 'nosniff')
      .expect(({ headers }) =>
        expect(headers).not.toHaveProperty('x-powered-by'),
      )
  })

  it('returns JSON for unknown routes', async () => {
    const response = await request(server).get('/unknown').expect(404)
    expect(response.body.error).toEqual({
      code: 'NOT_FOUND',
      message: 'Not found',
    })
  })

  it('rejects empty queries and excessive limits before contacting a provider', async () => {
    await request(server).get('/api/v1/search?q=%20').expect(400)
    await request(server)
      .get('/api/v1/search?q=Bj%C3%B6rk&limit=99')
      .expect(400)
    await request(server)
      .get('/api/v1/search?q=Bj%C3%B6rk&cursor=bogus')
      .expect(400)
    await request(server)
      .get('/api/v1/search/suggestions?q=Bj%C3%B6rk')
      .expect(503)
  })

  it('defaults to a loopback listener and rejects invalid ports', () => {
    expect(readApiConfig(env)).toMatchObject({
      API_HOST: '127.0.0.1',
      API_PORT: 3000,
    })
    expect(() => readApiConfig({ API_PORT: '65536' })).toThrow('API_PORT')
  })
})

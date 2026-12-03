import { createServer } from 'node:http'
import express from 'express'
import { errorHandler } from '../apps/api/src/middleware/errors.js'
import { requestContext } from '../apps/api/src/middleware/request.js'
import { once } from 'node:events'
import request from 'supertest'
import { expect, it } from 'vitest'
import { createApp } from '../apps/api/src/app.js'
import { readApiConfig } from '../apps/api/src/config.js'
import { createHealthService } from '../apps/api/src/services/health.js'
import { createLogger } from '../apps/api/src/utilities/logger.js'
const config = readApiConfig({
  DATABASE_URL: 'postgresql://localhost/test',
  REDIS_URL: 'redis://localhost:6379',
})
it('enforces CORS, body limits, JSON parsing and unique server request IDs', async () => {
  const server = createServer(
    createApp(
      config,
      createHealthService({
        database: async () => true,
        redis: async () => true,
      }),
    ),
  ).listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const first = await request(server)
      .get('/api/v1/health')
      .set('X-Request-ID', 'untrusted')
    const second = await request(server).get('/api/v1/health')
    expect(first.body.requestId).toBe(first.headers['x-request-id'])
    expect(first.body.requestId).not.toBe(second.body.requestId)
    await request(server)
      .get('/api/v1/health')
      .set('Origin', 'https://evil.example')
      .expect(403)
    await request(server)
      .options('/api/v1/health')
      .set('Origin', 'http://127.0.0.1:5173')
      .set('Access-Control-Request-Method', 'GET')
      .expect(204)
      .expect('Access-Control-Allow-Origin', 'http://127.0.0.1:5173')
    await request(server)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{')
      .expect(400)
    await request(server)
      .post('/api/v1/health')
      .send({ value: 'a'.repeat(17000) })
      .expect(413)
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((e) => (e ? reject(e) : resolve())),
    )
  }
})
it('returns generic readiness failure and rejects readiness after draining', async () => {
  const service = createHealthService({
    database: async () => {
      throw new Error('secret database URL')
    },
    redis: async () => true,
  })
  expect(await service.ready()).toBe(false)
  const healthy = createHealthService({
    database: async () => true,
    redis: async () => true,
  })
  expect(await healthy.ready()).toBe(true)
  healthy.drain()
  expect(await healthy.ready()).toBe(false)
})
it('bounds dependency health checks', async () => {
  const service = createHealthService(
    { database: () => new Promise(() => {}), redis: async () => true },
    5,
  )
  expect(await service.ready()).toBe(false)
})
it('redacts secrets, connection URLs and error objects from structured logs', () => {
  const lines: string[] = []
  createLogger((line) => lines.push(line))('error', 'dependency_failed', {
    authorization: 'Bearer secret',
    nested: { password: 'secret' },
    detail: new Error('secret'),
    endpoint: 'redis://secret@localhost',
  })
  const output = lines.join('')
  expect(output).not.toContain('secret')
  expect(JSON.parse(output).event).toBe('dependency_failed')
})
it('rejects permissive origins and unsafe production defaults', () => {
  expect(() =>
    readApiConfig({
      ...process.env,
      DATABASE_URL: config.DATABASE_URL,
      REDIS_URL: config.REDIS_URL,
      CORS_ORIGINS: '*',
    }),
  ).toThrow('CORS_ORIGINS')
  expect(() =>
    readApiConfig({
      DATABASE_URL: config.DATABASE_URL,
      REDIS_URL: config.REDIS_URL,
      NODE_ENV: 'production',
    }),
  ).toThrow()
})

it('returns a generic 500 for unexpected errors and bounds request execution', async () => {
  const app = express()
  app.use(requestContext(20))
  app.get('/error', () => {
    throw new Error('private-stack-and-password')
  })
  app.get('/slow', () => {})
  app.use(errorHandler)
  const server = createServer(app).listen(0, '127.0.0.1')
  await once(server, 'listening')
  try {
    const failure = await request(server).get('/error').expect(500)
    expect(failure.body.error).toEqual({
      code: 'INTERNAL_ERROR',
      message: 'An internal error occurred',
    })
    expect(JSON.stringify(failure.body)).not.toContain('private')
    const timeout = await request(server).get('/slow').expect(504)
    expect(timeout.body.error.code).toBe('REQUEST_TIMEOUT')
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    )
  }
})

import { expect, it } from 'vitest'
import request from 'supertest'
import { createApp } from '../apps/api/src/app.js'
import { readApiConfig } from '../apps/api/src/config/env.js'
import { redact } from '../apps/api/src/utilities/logger.js'
import { createHealthService } from '../apps/api/src/services/health.js'
import {
  boundedJson,
  providerDestination,
  publicAddress,
  selectAddress,
} from '../apps/api/src/providers/outbound.js'
import {
  createStorage,
  storageConfig,
} from '../apps/api/src/services/storage.js'

it('enforces exact HTTPS provider destinations and rejects mixed or non-public DNS answers', () => {
  const official = 'https://musicbrainz.org/ws/2/recording'
  expect(providerDestination(official, 'GET').href).toBe(official)
  expect(() => providerDestination(official, 'POST')).toThrow()
  expect(() =>
    providerDestination('http://musicbrainz.org/ws/2/recording', 'GET'),
  ).toThrow()
  expect(() =>
    providerDestination('https://musicbrainz.org:9443/ws/2/recording', 'GET'),
  ).toThrow()
  expect(() =>
    providerDestination('https://musicbrainz.org/not-approved', 'GET'),
  ).toThrow()
  expect(() =>
    providerDestination('https://example.test/ws/2/recording', 'GET'),
  ).toThrow()
  expect(
    [
      '10.0.0.1',
      '127.0.0.1',
      '169.254.12.34',
      '100.64.0.1',
      '192.0.2.1',
      '198.18.1.1',
      '240.0.0.1',
      '::ffff:127.0.0.1',
      '::1',
      'fe80::4',
      'fc00::1',
      '2001:db8::1',
      '3fff::1',
      '2002::1',
    ].filter(publicAddress),
  ).toEqual([])
  const approved = { address: '93.184.216.34', family: 4 }
  expect(
    selectAddress([approved, { address: '2606:4700::1111', family: 6 }]),
  ).toEqual(approved)
  expect(() =>
    selectAddress([approved, { address: '::1', family: 6 }]),
  ).toThrow()
  expect(() => selectAddress([{ ...approved, family: 6 }])).toThrow()
})

it('caps undeclared provider body sizes and preserves valid Unicode responses', async () => {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(9))
      controller.enqueue(new Uint8Array(9))
      controller.close()
    },
  })
  await expect(boundedJson(new Response(stream), 16)).rejects.toThrow(
    'size limit',
  )
  await expect(
    boundedJson(Response.json({ title: '東京' }), 64),
  ).resolves.toEqual({ title: '東京' })
})

it('rejects unsafe production storage endpoints and storage grants outside the prefix or TTL', () => {
  const config = {
    NODE_ENV: 'production' as const,
    S3_BUCKET: 'test-private',
    S3_REGION: 'us-east-1',
  }
  expect(
    storageConfig.safeParse({
      ...config,
      S3_ENDPOINT: 'http://storage.example',
    }).success,
  ).toBe(false)
  expect(
    storageConfig.safeParse({
      ...config,
      S3_ENDPOINT: 'https://user:pass@storage.example',
    }).success,
  ).toBe(false)
  const storage = createStorage(storageConfig.parse(config))
  try {
    expect(() => storage.sign('some-other-prefix/track.mp3', 3)).toThrow()
    expect(() =>
      storage.sign(
        'temporary/12345678-1234-1234-1234-123456789abc/12345678-1234-1234-1234-123456789abc.mp3',
        31,
      ),
    ).toThrow()
  } finally {
    storage.close()
  }
})

it('redacts credentials in free-text diagnostics and rejects disabled production TLS verification', () => {
  expect(
    redact({
      accessKeyId: 'fixture-key',
      diagnostic:
        'Basic fixture-basic __Host-soundfetch_session=fixture-cookie https://storage.example/file?signature=fixture-signature',
    }),
  ).toEqual({
    accessKeyId: '[REDACTED]',
    diagnostic: '[REDACTED] session=[REDACTED] [REDACTED_URL]',
  })
  expect(() =>
    readApiConfig({
      NODE_ENV: 'production',
      NODE_TLS_REJECT_UNAUTHORIZED: '0',
    }),
  ).toThrow('TLS certificate verification')
})

it('rejects query arguments on routes without a query contract', async () => {
  const config = readApiConfig({
    DATABASE_URL: 'postgresql://localhost/test',
    REDIS_URL: 'redis://localhost:6379',
  })
  const app = createApp(
    config,
    createHealthService({
      database: async () => true,
      redis: async () => true,
    }),
  )
  await request(app).get('/api/v1/health?unexpected=yes').expect(400)
  await request(app)
    .delete('/api/v1/history')
    .send({ unauthorized: 'field' })
    .expect(400)
  await request(app)
    .post('/api/v1/tracks/resolve?unexpected=yes')
    .send({})
    .expect(400)
  await request(app)
    .get('/api/v1/health')
    .expect(200)
    .expect('X-Frame-Options', 'DENY')
})

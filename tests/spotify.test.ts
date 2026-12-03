import { once } from 'node:events'
import { createServer } from 'node:http'
import request from 'supertest'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createApp } from '../apps/api/src/app.js'
import { readApiConfig } from '../apps/api/src/config/env.js'
import { createSpotifyClient } from '../apps/api/src/providers/spotify.js'
import { createHealthService } from '../apps/api/src/services/health.js'
import { parseSpotifyTrack } from '../apps/api/src/validators/spotify.js'

const id = '11dFghVXANMlKmJXsNCbNl'
const link = 'https://open.spotify.com/track/' + id
const env = {
  DATABASE_URL: 'postgresql://localhost/test',
  REDIS_URL: 'redis://localhost:6379',
}
const enabled = {
  ...env,
  SPOTIFY_RESOLVE_ENABLED: 'true',
  SPOTIFY_ACCESS_VERIFIED: 'true',
  SPOTIFY_CLIENT_ID: 'test',
  SPOTIFY_CLIENT_SECRET: 'secret',
  SPOTIFY_MARKET: 'US',
}
const health = createHealthService({
  database: async () => true,
  redis: async () => true,
})
const fixture = {
  id,
  type: 'track',
  name: 'Song',
  artists: [{ name: 'Artist' }],
  album: {
    name: 'Album',
    images: [{ url: 'https://i.scdn.co/image/deadbeef' }],
  },
  duration_ms: 135000,
  preview_url: 'https://invalid.example/preview',
}
const bearer = (value = 'test-token') =>
  Response.json({ access_token: value, token_type: 'Bearer', expires_in: 3600 })

describe('Spotify track links', () => {
  it.each([
    link,
    link + '?si=example',
    link + '/#fragment',
    link.replace('.com', '.com:443'),
    'spotify:track:' + id,
  ])('accepts %s', (url) => expect(parseSpotifyTrack(url)).toBe(id))
  it.each([
    '',
    42,
    'spotify:album:' + id,
    'https://spotify.link/abc',
    'https://spoti.fi/abc',
    link.replace('https:', 'http:'),
    link.replace('.com', '.com.evil.test'),
    link.replace('.com', '.com.'),
    link.replace('.com', '.com:444'),
    link.replace('//', '//user:pass@'),
    link.replace('//', '//@'),
    link.replace('/track/', '/album/'),
    link + '/extra',
    link + '?' + 'a'.repeat(512),
    link.replace('/track/', '/album/../track/'),
    link.replace('/track/', '/%74rack/'),
    link.replace('/track/', '/track//'),
    link.slice(0, -1),
    link.replace('/track/', '\\track\\'),
    link.replace(id, id.slice(0, -1) + '_'),
    link + '\n',
  ])('rejects %s', (url) => expect(() => parseSpotifyTrack(url)).toThrow())
})

describe('Spotify resolve HTTP integration with mocked upstream', () => {
  const fetcher = vi.fn<typeof fetch>()
  const rate = { reserve: vi.fn(async () => 0), backoff: vi.fn(async () => {}) }
  const servers: ReturnType<typeof createServer>[] = []
  async function start(config: NodeJS.ProcessEnv, withClient = true) {
    const server = createServer(
      createApp(
        readApiConfig(config),
        health,
        undefined,
        withClient
          ? createSpotifyClient(
              { clientId: 'test', clientSecret: 'secret', market: 'US' },
              rate,
              fetcher,
            )
          : undefined,
      ),
    ).listen(0, '127.0.0.1')
    servers.push(server)
    await once(server, 'listening')
    return request(server)
  }
  let api: Awaited<ReturnType<typeof start>>
  beforeAll(async () => {
    api = await start(enabled)
  })
  afterAll(async () => {
    await Promise.all(
      servers.map(
        (server) =>
          new Promise<void>((resolve, reject) =>
            server.close((error) => (error ? reject(error) : resolve())),
          ),
      ),
    )
  })
  const post = () => api.post('/api/v1/tracks/resolve').send({ url: link })
  it('defaults off and requires both access verification and backend credentials', async () => {
    const disabled = await start(env)
    await disabled
      .post('/api/v1/tracks/resolve')
      .send({ url: link })
      .expect(503)
      .expect(({ body }) => expect(body.error.code).toBe('SPOTIFY_DISABLED'))
    const unverified = await start({
      ...enabled,
      SPOTIFY_ACCESS_VERIFIED: 'false',
    })
    await unverified
      .post('/api/v1/tracks/resolve')
      .send({ url: link })
      .expect(503)
      .expect(({ body }) => expect(body.error.code).toBe('SPOTIFY_DISABLED'))
    const missing = await start(
      { ...enabled, SPOTIFY_CLIENT_SECRET: undefined },
      false,
    )
    await missing
      .post('/api/v1/tracks/resolve')
      .send({ url: link })
      .expect(503)
      .expect(({ body }) =>
        expect(body.error.code).toBe('SPOTIFY_CREDENTIALS_MISSING'),
      )
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('accepts preflight for this route and rejects invalid links before any upstream requests', async () => {
    await api
      .options('/api/v1/tracks/resolve')
      .set('Origin', 'http://127.0.0.1:5173')
      .set('Access-Control-Request-Method', 'POST')
      .expect(204)
      .expect('Access-Control-Allow-Methods', 'POST')
    await api
      .post('/api/v1/tracks/resolve')
      .send({ url: 'not a link' })
      .expect(400)
    await api
      .post('/api/v1/tracks/resolve')
      .send({ url: 'https://example.com/track/' + id })
      .expect(400)
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('uses fixed HTTPS endpoints and reuses the token, returning attributed metadata only', async () => {
    fetcher
      .mockResolvedValueOnce(bearer())
      .mockResolvedValueOnce(Response.json(fixture))
      .mockResolvedValueOnce(Response.json(fixture))
    const { body } = await post()
      .expect(200)
      .expect('Cache-Control', 'no-store')
    expect(body.data).toEqual({
      provider: 'spotify',
      id,
      title: 'Song',
      artist: 'Artist',
      album: 'Album',
      durationMs: 135000,
      artwork: 'https://i.scdn.co/image/deadbeef',
      attribution: { name: 'Spotify', url: link },
    })
    await post().expect(200)
    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      'https://accounts.spotify.com/api/token',
      'https://api.spotify.com/v1/tracks/' + id + '?market=US',
      'https://api.spotify.com/v1/tracks/' + id + '?market=US',
    ])
    expect(
      fetcher.mock.calls.every(([, init]) => init?.redirect === 'error'),
    ).toBe(true)
    expect(fetcher.mock.calls[2]?.[1]?.headers).toMatchObject({
      Authorization: 'Bearer test-token',
    })
  })
  it('refreshes a rejected token once, rejects malformed metadata and maps missing tracks', async () => {
    fetcher
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(bearer('renewed'))
      .mockResolvedValueOnce(Response.json({ ...fixture, album: null }))
    await post()
      .expect(503)
      .expect(({ body }) => expect(body.error.code).toBe('SPOTIFY_UNAVAILABLE'))
    expect(fetcher.mock.lastCall?.[1]?.headers).toMatchObject({
      Authorization: 'Bearer renewed',
    })
    fetcher.mockResolvedValueOnce(new Response(null, { status: 404 }))
    await post()
      .expect(404)
      .expect(({ body }) =>
        expect(body.error.code).toBe('SPOTIFY_TRACK_NOT_FOUND'),
      )
  })
  it('honors Retry-After and stops calling Spotify during cooldown', async () => {
    fetcher.mockResolvedValueOnce(
      new Response(null, { status: 429, headers: { 'Retry-After': '12' } }),
    )
    await post().expect(429).expect('Retry-After', '12')
    const calls = fetcher.mock.calls.length
    await post().expect(429)
    expect(fetcher).toHaveBeenCalledTimes(calls)
    expect(rate.backoff).toHaveBeenCalledWith(12)
  })
})

it('renews an expired token and never makes a request when the shared rate gate denies admission', async () => {
  const upstream = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(bearer('first'))
    .mockResolvedValueOnce(Response.json(fixture))
    .mockResolvedValueOnce(bearer('second'))
    .mockResolvedValueOnce(Response.json(fixture))
  const reserve = vi.fn(async () => 0)
  const resolve = createSpotifyClient(
    { clientId: 'test', clientSecret: 'secret', market: 'US' },
    { reserve, backoff: async () => {} },
    upstream,
  )
  const now = vi.spyOn(Date, 'now').mockReturnValue(1000)
  const { signal } = new AbortController()
  try {
    await resolve(id, signal)
    now.mockReturnValue(3601000)
    await resolve(id, signal)
    expect(upstream.mock.lastCall?.[1]?.headers).toMatchObject({
      Authorization: 'Bearer second',
    })
    reserve.mockResolvedValueOnce(8)
    await expect(resolve(id, signal)).rejects.toMatchObject({
      status: 429,
      retryAfter: 8,
    })
    expect(upstream).toHaveBeenCalledTimes(4)
  } finally {
    now.mockRestore()
  }
})

import { createHmac, randomBytes } from 'node:crypto'
import { createApp } from './app.js'
import { readApiConfig } from './config/env.js'
import { createDatabase } from './repositories/database.js'
import { createRedis } from './services/redis.js'
import { createHealthService } from './services/health.js'
import { log } from './utilities/logger.js'
import { createSearch } from './services/search.js'
import { musicBrainz, jamendo } from './providers/catalogs.js'
import { providerTransport } from './providers/transport.js'
import { providerFetch } from './providers/outbound.js'
import { createSpotifyClient } from './providers/spotify.js'
import { ownedCatalog } from './providers/owned-audio.js'
import { jamendoAudio } from './providers/jamendo-audio.js'
import { createOwnedRepository } from './repositories/owned-catalog.js'
import { createAudioSources } from './services/audio-sources.js'
import { downloadQueues } from './services/download-queue.js'
import { createStorage, storageConfig } from './services/storage.js'
import { createDownloads } from './services/downloads.js'
import { createSessions } from './services/sessions.js'
const config = readApiConfig(process.env)
const database = createDatabase(config.DATABASE_URL)
const redis = createRedis(config.REDIS_URL, config.REDIS_NAMESPACE)
const health = createHealthService({
  database: () => database.$queryRaw`SELECT 1`,
  redis: () => redis.client.ping(),
})
const transport = (name: string, interval: number) =>
  providerTransport(
    async () =>
      (await redis.client.set(
        config.REDIS_NAMESPACE + ':provider-rate:' + name,
        '1',
        'PX',
        interval,
        'NX',
      )) === 'OK',
    providerFetch,
    2200,
    Math.min(interval + 350, 2300),
  )
const providers = []
const audioProviders = []
let owned: ReturnType<typeof ownedCatalog> | undefined
if (config.OWNED_AUDIO_ROOT) {
  owned = ownedCatalog(createOwnedRepository(database), config.OWNED_AUDIO_ROOT)
  providers.push(owned.metadata)
  audioProviders.push(owned.audio)
}
if (config.MUSICBRAINZ_CONTACT)
  providers.push(
    musicBrainz(config.MUSICBRAINZ_CONTACT, transport('musicbrainz', 1100)),
  )
if (config.JAMENDO_APPROVED === 'true' && config.JAMENDO_CLIENT_ID) {
  const fetchJson = transport('jamendo', config.JAMENDO_MIN_INTERVAL_MS)
  const metadata = jamendo(
    config.JAMENDO_CLIENT_ID,
    config.JAMENDO_MIN_INTERVAL_MS,
    fetchJson,
  )
  providers.push(metadata)
  if (config.JAMENDO_AUDIO_APPROVED === 'true')
    audioProviders.push(
      jamendoAudio(metadata, config.JAMENDO_CLIENT_ID, fetchJson),
    )
}
const search = createSearch(providers, {
  get: (key) => redis.get('cache', key),
  set: (key, value, ttl) => redis.set('cache', key, value, ttl),
})
const spotifyRateKey = config.REDIS_NAMESPACE + ':provider-rate:spotify'
const spotify =
  config.SPOTIFY_RESOLVE_ENABLED === 'true' &&
  config.SPOTIFY_ACCESS_VERIFIED === 'true' &&
  config.SPOTIFY_CLIENT_ID &&
  config.SPOTIFY_CLIENT_SECRET &&
  config.SPOTIFY_MARKET
    ? createSpotifyClient(
        {
          clientId: config.SPOTIFY_CLIENT_ID,
          clientSecret: config.SPOTIFY_CLIENT_SECRET,
          market: config.SPOTIFY_MARKET,
        },
        {
          async reserve() {
            const ttl = await redis.client.eval(
              "if redis.call('SET', KEYS[1], '1', 'PX', 1100, 'NX') then return 0 end return math.max(1, redis.call('PTTL', KEYS[1]))",
              1,
              spotifyRateKey,
            )
            if (typeof ttl !== 'number' || ttl < 0)
              throw new Error('Invalid Spotify rate state')
            return Math.ceil(ttl / 1000)
          },
          backoff(seconds) {
            return redis.client.eval(
              "if redis.call('PTTL', KEYS[1]) < tonumber(ARGV[1]) then return redis.call('SET', KEYS[1], '1', 'PX', ARGV[1]) end return 0",
              1,
              spotifyRateKey,
              seconds * 1000,
            )
          },
        },
      )
    : undefined
const sources = createAudioSources(search, audioProviders, {
  high: config.AUDIO_MATCH_HIGH,
  possible: config.AUDIO_MATCH_POSSIBLE,
})
const storage = process.env.S3_BUCKET
  ? createStorage(storageConfig.parse(process.env))
  : undefined
const queues =
  storage && downloadQueues(config.REDIS_URL, config.REDIS_NAMESPACE)
if (storage && config.NODE_ENV === 'production' && !config.SESSION_RATE_KEY)
  throw new Error(
    'SESSION_RATE_KEY is required for production download sessions.',
  )
const rateKey = config.SESSION_RATE_KEY ?? randomBytes(32)
const downloads =
  storage && queues
    ? {
        service: createDownloads(database, queues, storage, sources, owned),
        sessions: createSessions(database, config),
        async allowSession(address: string) {
          const bucket = Math.floor(Date.now() / 900000)
          const key = createHmac('sha256', rateKey)
            .update(bucket + ':' + address)
            .digest('hex')
          const limitKey = config.REDIS_NAMESPACE + ':session-new:' + key
          const count = await redis.client.eval(
            "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],900) end; return n",
            1,
            limitKey,
          )
          return typeof count === 'number' && count <= 5
        },
      }
    : undefined
const server = createApp(
  config,
  health,
  search,
  spotify,
  sources,
  downloads,
).listen(config.API_PORT, config.API_HOST, () => log('info', 'server_started'))
server.requestTimeout = config.REQUEST_TIMEOUT_MS
server.maxHeadersCount = 100
server.headersTimeout = Math.min(5000, config.REQUEST_TIMEOUT_MS)
server.timeout = config.REQUEST_TIMEOUT_MS
server.keepAliveTimeout = 5000
redis.client.connect().catch(() => log('error', 'redis_startup_failed'))
let closing = false
async function shutdown() {
  if (closing) return
  closing = true
  health.drain()
  const deadline = setTimeout(() => {
    log('error', 'shutdown_timeout')
    server.closeAllConnections()
    process.exit(1)
  }, config.SHUTDOWN_TIMEOUT_MS)
  try {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    )
    await database.$disconnect()
    await queues?.close()
    storage?.close()
    redis.close()
    clearTimeout(deadline)
    log('info', 'server_stopped')
  } catch {
    log('error', 'shutdown_failed')
    process.exitCode = 1
  }
}
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => {
    void shutdown()
  })
server.on('error', () => {
  log('error', 'server_failed')
  void shutdown()
})

import { createApp } from './app.js'
import { readApiConfig } from './config/env.js'
import { createDatabase } from './repositories/database.js'
import { createRedis } from './services/redis.js'
import { createHealthService } from './services/health.js'
import { log } from './utilities/logger.js'
const config = readApiConfig(process.env)
const database = createDatabase(config.DATABASE_URL)
const redis = createRedis(config.REDIS_URL, config.REDIS_NAMESPACE)
const health = createHealthService({
  database: () => database.$queryRaw`SELECT 1`,
  redis: () => redis.client.ping(),
})
const server = createApp(config, health).listen(
  config.API_PORT,
  config.API_HOST,
  () => log('info', 'server_started'),
)
server.requestTimeout = config.REQUEST_TIMEOUT_MS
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

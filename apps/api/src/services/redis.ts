import { Redis } from 'ioredis'
import { z } from 'zod'
import { log } from '../utilities/logger.js'
export function createRedis(url: string, namespace: string) {
  const client = new Redis(url, {
    lazyConnect: true,
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    connectTimeout: 2000,
    commandTimeout: 2000,
    retryStrategy: (attempts) => Math.min(attempts * 200, 2000),
  })
  client.on('error', () => log('error', 'redis_connection_failed'))
  const key = (scope: 'cache' | 'session' | 'quota', id: string) =>
    namespace +
    ':' +
    scope +
    ':' +
    z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,200}$/)
      .parse(id)
  return {
    client,
    async set(
      scope: 'cache' | 'session' | 'quota',
      id: string,
      value: string,
      ttl: number,
    ) {
      z.number().int().min(1).max(2592000).parse(ttl)
      await client.set(key(scope, id), value, 'EX', ttl)
    },
    get(scope: 'cache' | 'session' | 'quota', id: string) {
      return client.get(key(scope, id))
    },
    close() {
      client.disconnect()
    },
  }
}

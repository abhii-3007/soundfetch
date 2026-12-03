import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import request from 'supertest'
import { expect, it } from 'vitest'
import { createDatabase } from '../../apps/api/src/repositories/database.js'
import { createRedis } from '../../apps/api/src/services/redis.js'
import { createHealthService } from '../../apps/api/src/services/health.js'
import { createApp } from '../../apps/api/src/app.js'
import { readApiConfig } from '../../apps/api/src/config.js'
it('verifies migrated constraints, Redis TTL isolation and API readiness against real dependencies', async () => {
  const config = readApiConfig(process.env)
  const db = createDatabase(config.DATABASE_URL)
  const namespace = 'soundfetch-test-' + randomUUID()
  const redis = createRedis(config.REDIS_URL, namespace)
  const health = createHealthService({
    database: () => db.$queryRaw`SELECT 1`,
    redis: () => redis.client.ping(),
  })
  const server = createServer(createApp(config, health))
  let sessionId: string | undefined
  try {
    await redis.client.connect()
    const session = await db.session.create({
      data: {
        tokenHash: randomUUID().replaceAll('-', '').padEnd(64, '0'),
        expiresAt: new Date(Date.now() + 60000),
      },
    })
    sessionId = session.id
    await expect(
      db.usageQuota.create({
        data: {
          sessionId: randomUUID(),
          resource: 'downloads',
          windowStart: new Date(),
          windowEnd: new Date(Date.now() + 1000),
          limit: 1,
        },
      }),
    ).rejects.toThrow()
    await expect(
      db.usageQuota.create({
        data: {
          sessionId,
          resource: 'downloads',
          windowStart: new Date(),
          windowEnd: new Date(Date.now() + 1000),
          limit: -1,
        },
      }),
    ).rejects.toThrow()
    await redis.set('cache', 'probe', 'cached', 1)
    await redis.set('session', 'probe', 'session', 60)
    expect(await redis.get('cache', 'probe')).toBe('cached')
    await new Promise((resolve) => setTimeout(resolve, 1100))
    expect(await redis.get('cache', 'probe')).toBeNull()
    expect(await redis.get('session', 'probe')).toBe('session')
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const ready = await request(server).get('/api/v1/ready').expect(200)
    expect(ready.body.data).toEqual({ status: 'ready' })
    health.drain()
    const unavailable = await request(server).get('/api/v1/ready').expect(503)
    expect(unavailable.body.error).toEqual({
      code: 'NOT_READY',
      message: 'Service is unavailable',
    })
  } finally {
    if (server.listening)
      await new Promise<void>((resolve, reject) =>
        server.close((e) => (e ? reject(e) : resolve())),
      )
    await redis.client.del(
      namespace + ':cache:probe',
      namespace + ':session:probe',
    )
    redis.close()
    if (sessionId) await db.session.delete({ where: { id: sessionId } })
    await db.$disconnect()
  }
})

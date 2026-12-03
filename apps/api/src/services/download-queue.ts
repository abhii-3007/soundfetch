import { Queue } from 'bullmq'
export const activeDownloadStates = [
  'QUEUED',
  'FETCHING',
  'VALIDATING',
  'PROCESSING',
  'UPLOADING',
] as const
export function downloadQueues(redisUrl: string, namespace: string) {
  const url = new URL(redisUrl)
  const connection = {
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: Number(url.port || 6379),
    db: Number(url.pathname.slice(1) || 0),
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    ...(url.password ? { password: decodeURIComponent(url.password) } : {}),
    ...(url.protocol === 'rediss:'
      ? { tls: { servername: url.hostname } }
      : {}),
  }
  const prefix = namespace + ':audio'
  const queue = new Queue<{ id: string }>('downloads', {
    connection,
    prefix,
    defaultJobOptions: {
      attempts: 3,
      backoff: { type: 'exponential', delay: 1000, jitter: 0.35 },
      removeOnComplete: true,
      removeOnFail: { age: 86400, count: 1000 },
    },
  })
  const dead = new Queue<{ id: string }>('dead-letter', {
    connection,
    prefix,
    defaultJobOptions: { removeOnComplete: { age: 86400, count: 1000 } },
  })
  return {
    connection,
    prefix,
    queue,
    dead,
    enqueue: (id: string) => queue.add('convert', { id }, { jobId: id }),
    async close() {
      await Promise.all([queue.close(), dead.close()])
    },
  }
}
export type DownloadQueues = ReturnType<typeof downloadQueues>

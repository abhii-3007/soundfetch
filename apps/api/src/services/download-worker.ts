import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { UnrecoverableError, Worker } from 'bullmq'
import { z } from 'zod'
import type { PrismaClient, JobStatus } from '../generated/prisma/client.js'
import type { ownedCatalog } from '../providers/owned-audio.js'
import { activeDownloadStates, type DownloadQueues } from './download-queue.js'
import { storageLifetime } from './downloads.js'
import type { DownloadStorage } from './storage.js'
import { log } from '../utilities/logger.js'

export interface MediaInput {
  sourcePath: string
  format: 'wav' | 'mp3'
  directory: string
  bitrate: number
  signal: AbortSignal
  stage: (
    status: 'VALIDATING' | 'PROCESSING',
    progress: number,
  ) => Promise<void>
}
type Processor = (input: MediaInput) => Promise<string>
const active = [...activeDownloadStates]
const objectKey = z
  .string()
  .regex(/^temporary\/[a-f0-9-]{36}\/[a-f0-9-]{36}\.mp3$/)
const payload = z.strictObject({ id: z.uuid() })
export function runDownloadWorker(
  db: PrismaClient,
  queues: DownloadQueues,
  storage: DownloadStorage,
  owned: ReturnType<typeof ownedCatalog>,
  processMedia: Processor,
  tempRoot = tmpdir(),
) {
  const worker = new Worker(
    'downloads',
    async (task) => {
      const input = payload.safeParse(task.data)
      if (!input.success || input.data.id !== task.id)
        throw new UnrecoverableError('INVALID_JOB')
      const { id } = input.data
      const job = await db.downloadJob.findUnique({ where: { id } })
      if (
        !job ||
        !job.requestedTrack ||
        !job.bitrate ||
        !active.some((state) => state === job.status)
      )
        return
      const runToken = randomUUID()
      const claimed = await db.downloadJob.updateMany({
        where: {
          id,
          status: { in: active },
          runToken: job.runToken,
          session: { expiresAt: { gt: new Date() } },
        },
        data: { status: 'FETCHING', progress: 5, runToken },
      })
      if (!claimed.count) return
      const controller = new AbortController()
      const signal = AbortSignal.any([
        controller.signal,
        AbortSignal.timeout(120000),
      ])
      const where = () => ({
        id,
        runToken,
        status: { in: active },
        session: { expiresAt: { gt: new Date() } },
      })
      const stage = async (status: JobStatus, progress: number) => {
        signal.throwIfAborted()
        const result = await db.downloadJob.updateMany({
          where: where(),
          data: { status, progress },
        })
        if (!result.count) {
          controller.abort()
          signal.throwIfAborted()
        }
      }
      const monitor = setInterval(() => {
        void db.downloadJob
          .count({ where: where() })
          .then((count) => {
            if (!count) controller.abort()
          })
          .catch(() => controller.abort())
      }, 750)
      monitor.unref()
      let directory: string | undefined
      let upload: string | undefined
      let ready = false
      try {
        if (job.objectKey) await storage.remove(objectKey.parse(job.objectKey))
        const source = await owned.authorizeProcessing(
          job.sourceId,
          signal,
          job.licenseId,
        )
        if (!source) throw new UnrecoverableError('DOWNLOAD_DENIED')
        directory = await mkdtemp(join(tempRoot, 'soundfetch-'))
        const output = await processMedia({
          sourcePath: source.path,
          format: source.format,
          directory,
          bitrate: job.bitrate,
          signal,
          stage,
        })
        if (
          !(await owned.authorizeProcessing(
            job.sourceId,
            signal,
            job.licenseId,
          ))
        )
          throw new UnrecoverableError('DOWNLOAD_DENIED')
        await stage('UPLOADING', 90)
        upload = 'temporary/' + id + '/' + runToken + '.mp3'
        const recorded = await db.downloadJob.updateMany({
          where: where(),
          data: { objectKey: upload },
        })
        if (!recorded.count) return
        const { size } = await stat(output)
        await storage.upload(upload, output, size, signal)
        if (
          !(await owned.authorizeProcessing(
            job.sourceId,
            signal,
            job.licenseId,
          ))
        )
          throw new UnrecoverableError('DOWNLOAD_DENIED')
        const result = await db.downloadJob.updateMany({
          where: where(),
          data: {
            status: 'READY',
            progress: 100,
            bytes: size,
            completedAt: new Date(),
            expiresAt: new Date(Date.now() + storageLifetime),
            runToken: null,
          },
        })
        ready = result.count === 1
      } catch (error) {
        const terminal =
          error instanceof UnrecoverableError ||
          task.attemptsMade + 1 >= (task.opts.attempts ?? 1)
        const changed = await db.downloadJob.updateMany({
          where: where(),
          data: {
            status: terminal ? 'FAILED' : 'QUEUED',
            failureCode:
              error instanceof UnrecoverableError
                ? error.message
                : 'PROCESSING_FAILED',
            runToken: null,
          },
        })
        if (changed.count)
          throw error instanceof UnrecoverableError
            ? error
            : new Error('PROCESSING_FAILED')
      } finally {
        clearInterval(monitor)
        if (upload && !ready)
          try {
            await storage.remove(upload)
          } catch {
            log('error', 'download_object_cleanup_deferred')
          }
        if (directory)
          try {
            await rm(directory, { recursive: true, force: true })
          } catch {
            log('error', 'download_temp_cleanup_failed')
          }
      }
    },
    {
      connection: queues.connection,
      prefix: queues.prefix,
      concurrency: 2,
      maxStalledCount: 1,
    },
  )
  worker.on('error', () => log('error', 'download_worker_error'))
  worker.on('failed', () => log('error', 'download_attempt_failed'))
  let cleaning: Promise<void> | undefined
  async function maintain() {
    const now = new Date()
    await db.downloadJob.updateMany({
      where: {
        requestedTrack: { not: null },
        OR: [
          { status: 'READY', expiresAt: { lte: now } },
          {
            status: { in: active },
            createdAt: { lt: new Date(now.getTime() - 3600000) },
          },
        ],
      },
      data: { status: 'EXPIRED' },
    })
    await db.downloadJob.updateMany({
      where: {
        status: {
          in: [...active, 'READY', 'AUTHORIZING', 'COMPLETED', 'REVOKED'],
        },
        session: { expiresAt: { lte: now } },
      },
      data: { status: 'EXPIRED' },
    })
    const terminal = await db.downloadJob.findMany({
      where: {
        objectKey: { not: null },
        status: { in: ['EXPIRED', 'CANCELLED', 'FAILED'] },
      },
      take: 50,
    })
    for (const job of terminal) {
      try {
        await storage.remove(objectKey.parse(job.objectKey))
        await db.downloadJob.updateMany({
          where: { id: job.id, objectKey: job.objectKey, status: job.status },
          data: { objectKey: null },
        })
      } catch {
        log('error', 'download_object_cleanup_deferred')
      }
    }
    await db.$transaction(async (tx) => {
      const removable = await tx.downloadJob.findMany({
        where: {
          objectKey: null,
          status: { in: ['EXPIRED', 'CANCELLED', 'FAILED'] },
          OR: [
            { session: { expiresAt: { lte: now } } },
            {
              hiddenAt: { not: null },
              createdAt: { lt: new Date(now.getTime() - 86400000) },
            },
          ],
        },
        select: { id: true },
        take: 100,
      })
      const ids = removable.map(({ id }) => id)
      await tx.downloadHistory.deleteMany({ where: { jobId: { in: ids } } })
      await tx.downloadJob.deleteMany({ where: { id: { in: ids } } })
      await tx.session.deleteMany({
        where: {
          expiresAt: { lte: now },
          jobs: { none: {} },
          history: { none: {} },
        },
        limit: 100,
      })
    })
    const recover = await db.downloadJob.findMany({
      where: { requestedTrack: { not: null }, status: { in: active } },
      orderBy: { updatedAt: 'asc' },
      take: 100,
    })
    for (const job of recover) {
      const task = await queues.queue.getJob(job.id)
      if (!task) await queues.enqueue(job.id)
      else if ((await task.getState()) === 'failed')
        await db.downloadJob.updateMany({
          where: { id: job.id, status: { in: active } },
          data: {
            status: 'FAILED',
            failureCode: 'QUEUE_FAILED',
            runToken: null,
          },
        })
    }
    const failed = await db.downloadJob.findMany({
      where: {
        requestedTrack: { not: null },
        status: 'FAILED',
        deadLetteredAt: null,
      },
      orderBy: { updatedAt: 'asc' },
      take: 100,
    })
    for (const job of failed) {
      await queues.dead.add('failed', { id: job.id }, { jobId: job.id })
      await db.downloadJob.updateMany({
        where: { id: job.id, deadLetteredAt: null },
        data: { deadLetteredAt: new Date() },
      })
    }
    await queues.dead.clean(86400000, 100, 'wait')
    await queues.queue.clean(86400000, 100, 'failed')
  }
  function tick() {
    cleaning ??= maintain()
      .catch(() => log('error', 'download_reconciliation_failed'))
      .finally(() => {
        cleaning = undefined
      })
  }
  const timer = setInterval(tick, 15000)
  tick()
  return {
    async close() {
      clearInterval(timer)
      await worker.close()
      await cleaning
    },
    maintain,
  }
}

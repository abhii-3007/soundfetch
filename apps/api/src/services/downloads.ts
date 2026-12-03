import type {
  PrismaClient,
  DownloadJob,
  Prisma,
} from '../generated/prisma/client.js'
import type { AudioSourceService } from './audio-sources.js'
import type { ownedCatalog } from '../providers/owned-audio.js'
import { activeDownloadStates, type DownloadQueues } from './download-queue.js'
import type { DownloadStorage } from './storage.js'
import { ApiError } from '../utilities/errors.js'
import { log } from '../utilities/logger.js'
import { sessionRequired } from './sessions.js'

const denied = () =>
  new ApiError(
    403,
    'DOWNLOAD_DENIED',
    'This recording cannot be processed or delivered.',
  )
const missing = () =>
  new ApiError(404, 'JOB_NOT_FOUND', 'Download job not found.')
const active = [...activeDownloadStates]
export const storageLifetime = 15 * 60000
type Request = {
  trackId: string
  sourceId: string
  bitrate: number
  confirmed: boolean
  key: string
}
export function createDownloads(
  db: PrismaClient,
  queues: DownloadQueues,
  storage: DownloadStorage,
  sources: AudioSourceService,
  owned: ReturnType<typeof ownedCatalog> | undefined,
) {
  function view(job: DownloadJob, track: { title: string; artist: string }) {
    return {
      id: job.id,
      title: track.title,
      artist: track.artist,
      artwork: null,
      bytes: job.bytes,
      format: 'MP3',
      status: job.status.toLowerCase(),
      progress: job.progress,
      canRetry: false,
      canCancel: active.some((state) => state === job.status),
      file: null,
    }
  }
  async function requireJob(sessionId: string, id: string) {
    const job = await db.downloadJob.findFirst({
      where: { id, sessionId, requestedTrack: { not: null }, hiddenAt: null },
      include: {
        source: { include: { track: true } },
        session: { select: { expiresAt: true } },
      },
    })
    if (!job) throw missing()
    return job
  }
  return {
    async create(sessionId: string, input: Request, signal: AbortSignal) {
      if (!owned) throw denied()
      const sourceId = input.sourceId.slice('owned_'.length)
      const duplicate = async (job: DownloadJob) => {
        if (
          job.requestedTrack !== input.trackId ||
          job.sourceId !== sourceId ||
          job.bitrate !== input.bitrate ||
          job.confirmed !== input.confirmed
        )
          throw new ApiError(
            409,
            'IDEMPOTENCY_CONFLICT',
            'This request key belongs to a different download.',
          )
        const row = await requireJob(sessionId, job.id)
        return view(row, row.source.track)
      }
      const key = { sessionId, idempotencyKey: input.key }
      const existing = await db.downloadJob.findUnique({
        where: { sessionId_idempotencyKey: key },
      })
      if (existing) return duplicate(existing)
      const grant = await sources.download(
        input.trackId,
        input.sourceId,
        input.confirmed,
        signal,
      )
      const permitted = await owned.authorizeProcessing(sourceId, signal)
      if (grant.kind !== 'file' || !permitted) throw denied()
      const job = await db.$transaction(async (tx) => {
        const [session] = await tx.$queryRaw<{ expiresAt: Date }[]>`
          SELECT "expiresAt" FROM "Session" WHERE id=${sessionId}::uuid FOR UPDATE
        `
        if (!session || session.expiresAt <= new Date()) throw sessionRequired()
        const prior = await tx.downloadJob.findUnique({
          where: { sessionId_idempotencyKey: key },
        })
        if (prior) return prior
        const [daily, running] = await Promise.all([
          tx.downloadJob.count({
            where: {
              sessionId,
              createdAt: { gte: new Date(Date.now() - 86400000) },
            },
          }),
          tx.downloadJob.count({
            where: { sessionId, status: { in: active } },
          }),
        ])
        if (daily >= 10 || running >= 2)
          throw new ApiError(
            429,
            'DOWNLOAD_QUOTA',
            'Download limit reached. Try again later.',
          )
        return tx.downloadJob.create({
          data: {
            ...key,
            sourceId,
            licenseId: permitted.licenseId,
            requestedTrack: input.trackId,
            bitrate: input.bitrate,
            confirmed: input.confirmed,
          },
        })
      })
      if (job.status === 'QUEUED')
        try {
          await queues.enqueue(job.id)
        } catch {
          log('error', 'download_enqueue_deferred')
        }
      return duplicate(job)
    },
    async status(sessionId: string, id: string) {
      const job = await requireJob(sessionId, id)
      if (
        job.status === 'READY' &&
        job.expiresAt &&
        job.expiresAt <= new Date()
      )
        return view({ ...job, status: 'EXPIRED' }, job.source.track)
      return view(job, job.source.track)
    },
    async history(
      sessionId: string,
      limit: number,
      before?: { id: string; createdAt: Date },
    ) {
      const jobs = await db.downloadJob.findMany({
        where: {
          sessionId,
          requestedTrack: { not: null },
          hiddenAt: null,
          ...(before && {
            OR: [
              { createdAt: { lt: before.createdAt } },
              { createdAt: before.createdAt, id: { lt: before.id } },
            ],
          }),
        },
        include: { source: { include: { track: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: limit + 1,
      })
      const page = jobs.slice(0, limit)
      const last = page.at(-1)
      const items = page.map((job) =>
        view(
          job.status === 'READY' && job.expiresAt && job.expiresAt <= new Date()
            ? { ...job, status: 'EXPIRED' }
            : job,
          job.source.track,
        ),
      )
      return {
        items,
        nextCursor:
          last && jobs.length > limit
            ? last.createdAt.getTime() + '_' + last.id
            : null,
      }
    },
    async clearHistory(sessionId: string, id?: string) {
      await db.$transaction(async (tx) => {
        const [session] = await tx.$queryRaw<{ expiresAt: Date }[]>`
          SELECT "expiresAt" FROM "Session" WHERE id=${sessionId}::uuid FOR UPDATE
        `
        if (!session || session.expiresAt <= new Date()) throw sessionRequired()
        const scope = {
          ...(id && { id }),
          sessionId,
          requestedTrack: { not: null },
          hiddenAt: null,
        } satisfies Prisma.DownloadJobWhereInput
        const now = new Date()
        // Lock and hide all selected rows before changing job or delivery state.
        const hidden = await tx.downloadJob.updateMany({
          where: scope,
          data: { hiddenAt: now },
        })
        if (id && !hidden.count) throw missing()
        const selected = { ...scope, hiddenAt: { not: null } }
        await tx.downloadJob.updateMany({
          where: { ...selected, status: { in: active } },
          data: { status: 'CANCELLED' },
        })
        await tx.downloadJob.updateMany({
          where: { ...selected, status: 'READY' },
          data: { status: 'EXPIRED' },
        })
        await tx.downloadHistory.deleteMany({
          where: { sessionId, job: selected },
        })
      })
    },
    async file(sessionId: string, id: string, signal: AbortSignal) {
      const job = await requireJob(sessionId, id)
      if (
        job.status === 'EXPIRED' ||
        (job.expiresAt && job.expiresAt <= new Date())
      )
        throw new ApiError(
          410,
          'DOWNLOAD_EXPIRED',
          'This download has expired.',
        )
      if (job.status !== 'READY' || !job.objectKey || !job.expiresAt)
        throw new ApiError(
          409,
          'DOWNLOAD_NOT_READY',
          'The download is not ready.',
        )
      if (
        !(await owned?.authorizeProcessing(job.sourceId, signal, job.licenseId))
      )
        throw denied()
      const current = await requireJob(sessionId, id)
      if (current.status !== 'READY' || current.objectKey !== job.objectKey)
        throw new ApiError(
          410,
          'DOWNLOAD_EXPIRED',
          'This download has expired.',
        )
      const ttl = Math.min(
        30,
        Math.floor(
          (Math.min(
            job.expiresAt.getTime(),
            current.session.expiresAt.getTime(),
          ) -
            Date.now()) /
            1000,
        ),
      )
      if (ttl < 1)
        throw new ApiError(
          410,
          'DOWNLOAD_EXPIRED',
          'This download has expired.',
        )
      const url = await storage.sign(job.objectKey, ttl)
      return { url, expiresIn: ttl }
    },
    async cancel(sessionId: string, id: string) {
      await requireJob(sessionId, id)
      await db.downloadJob.updateMany({
        where: { id, sessionId, hiddenAt: null, status: { in: active } },
        data: { status: 'CANCELLED' },
      })
      const job = await requireJob(sessionId, id)
      return view(job, job.source.track)
    },
  }
}
export type Downloads = ReturnType<typeof createDownloads>

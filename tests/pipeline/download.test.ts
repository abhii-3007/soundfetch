import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { once } from 'node:events'
import { createServer } from 'node:http'
import express from 'express'
import { chromium } from '@playwright/test'
import request from 'supertest'
import { expect, it } from 'vitest'
import { createApp } from '../../apps/api/src/app.js'
import { readApiConfig } from '../../apps/api/src/config/env.js'
import { createHealthService } from '../../apps/api/src/services/health.js'
import { createDatabase } from '../../apps/api/src/repositories/database.js'
import { ownedCatalog } from '../../apps/api/src/providers/owned-audio.js'
import { createOwnedRepository } from '../../apps/api/src/repositories/owned-catalog.js'
import { createSearch } from '../../apps/api/src/services/search.js'
import { createAudioSources } from '../../apps/api/src/services/audio-sources.js'
import { defaultMatchThresholds } from '../../apps/api/src/services/recording-match.js'
import { downloadQueues } from '../../apps/api/src/services/download-queue.js'
import {
  createStorage,
  storageConfig,
} from '../../apps/api/src/services/storage.js'
import { createDownloads } from '../../apps/api/src/services/downloads.js'
import {
  createSessions,
  readSessionCookie,
} from '../../apps/api/src/services/sessions.js'
import { runDownloadWorker } from '../../apps/api/src/services/download-worker.js'
import { mediaProcessor } from '../../apps/worker/src/media.js'
import { originalTone } from '../fixtures/original-tone.js'

it('converts original licensed audio, isolates sessions, cancels queued jobs, and expires signed delivery', async () => {
  const config = readApiConfig(process.env)
  const db = createDatabase(config.DATABASE_URL)
  const namespace = 'pipeline-' + randomUUID()
  const queues = downloadQueues(config.REDIS_URL, namespace)
  const storage = createStorage(storageConfig.parse(process.env))
  const folder = await mkdtemp(join(tmpdir(), 'soundfetch-pipeline-test-'))
  const trackId = randomUUID(),
    sourceId = randomUUID()
  const filename = sourceId + '.wav'
  const sourcePath = join(folder, filename)
  const owned = ownedCatalog(createOwnedRepository(db), folder)
  const search = createSearch([owned.metadata], {
    get: async () => null,
    set: async () => {},
  })
  const sources = createAudioSources(
    search,
    [owned.audio],
    defaultMatchThresholds,
  )
  const service = createDownloads(db, queues, storage, sources, owned)
  const sessionService = createSessions(db, config)
  let worker: ReturnType<typeof runDownloadWorker> | undefined
  const health = createHealthService({
    database: async () => true,
    redis: async () => true,
  })
  const web = express()
  const api = createApp(config, health, search, undefined, sources, {
    service,
    sessions: sessionService,
    allowSession: async () => true,
  })
  web.use((req, res, next) =>
    req.path.startsWith('/api/') ? api(req, res, next) : next(),
  )
  web.use(express.static(join(process.cwd(), 'apps', 'web', 'dist')))
  web.get(['/search', '/downloads'], (_req, res) =>
    res.sendFile(join(process.cwd(), 'apps', 'web', 'dist', 'index.html')),
  )
  const server = createServer(web)
  const sessions: string[] = []
  try {
    await writeFile(sourcePath, originalTone())
    await db.catalogTrack.create({
      data: {
        id: trackId,
        provider: 'owned',
        providerTrackId: trackId,
        title: 'Original pipeline tone',
        artist: 'SoundFetch',
        durationMs: 100,
      },
    })
    await db.audioSource.create({
      data: {
        id: sourceId,
        trackId,
        provider: 'owned',
        providerAssetId: filename,
      },
    })
    await db.sourceLicense.create({
      data: {
        sourceId,
        licenseReference: 'CC0-1.0',
        provenanceReference: 'Original synthetic WAV',
        termsVersion: '1.0',
        reviewedBy: 'integration test',
        reviewedAt: new Date(),
        validFrom: new Date(Date.now() - 1000),
        validUntil: new Date(Date.now() + 86400000),
        territories: ['*'],
        permitsDownload: true,
        permitsTranscode: true,
      },
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string')
      throw new Error('Missing HTTP listener')
    const base = 'http://127.0.0.1:' + address.port + '/api/v1'
    config.CORS_ORIGINS.push(new URL(base).origin)
    const origin = new URL(base).origin
    const csrf = { Origin: origin, 'X-SoundFetch-CSRF': '1' }
    const establish = (cookie?: string) =>
      fetch(base + '/sessions', {
        method: 'POST',
        headers: { ...csrf, ...(cookie && { Cookie: cookie }) },
      })
    const openSession = async () => {
      const response = await establish()
      expect(response.status).toBe(201)
      const setCookie = response.headers.getSetCookie()[0]!
      expect(setCookie).toContain('HttpOnly')
      expect(setCookie).toContain('SameSite=Lax')
      expect(setCookie).toContain('Expires=')
      expect((await response.json()).data).toEqual({
        expiresAt: expect.any(String),
      })
      const cookie = setCookie.split(';')[0]!
      const id = await sessionService.authenticate(
        readSessionCookie(cookie, 'soundfetch_session'),
      )
      sessions.push(id)
      return { cookie, id }
    }
    const owner = await openSession()
    let auth = owner.cookie
    const other = await openSession()
    const stranger = other.cookie
    const production = createApp(
      {
        ...config,
        NODE_ENV: 'production',
        CORS_ORIGINS: ['https://soundfetch.example'],
      },
      health,
      undefined,
      undefined,
      undefined,
      {
        service,
        sessions: createSessions(db, { ...config, SESSION_TTL_SECONDS: 120 }),
        allowSession: async () => true,
      },
    )
    const productionSession = await request(production)
      .post('/api/v1/sessions')
      .set('Host', 'soundfetch.example')
      .set('Origin', 'https://soundfetch.example')
      .set('X-SoundFetch-CSRF', '1')
      .expect(201)
    const productionCookie = productionSession.header['set-cookie']![0]!
    expect(productionCookie).toMatch(/^__Host-soundfetch_session=/)
    expect(productionCookie).toContain('Secure')
    expect(productionCookie).toContain('HttpOnly')
    expect(productionCookie).toContain('Path=/')
    expect(productionCookie).not.toMatch(/Domain=/i)
    const validFor =
      Date.parse(productionSession.body.data.expiresAt) - Date.now()
    expect(validFor).toBeGreaterThan(115000)
    expect(validFor).toBeLessThanOrEqual(120000)
    sessions.push(
      await sessionService.authenticate(
        readSessionCookie(productionCookie, '__Host-soundfetch_session'),
      ),
    )
    const history = (cookie: string, query = '') =>
      fetch(base + '/history' + query, { headers: { Cookie: cookie } })
    expect((await history('soundfetch_session=invalid')).status).toBe(401)
    expect((await history(auth + '; ' + auth)).status).toBe(401)
    expect(
      (
        await fetch(base + '/history', {
          headers: { Authorization: 'Bearer ' + auth.split('=')[1] },
        })
      ).status,
    ).toBe(401)
    expect(
      (
        await fetch(base + '/sessions', {
          method: 'POST',
          headers: { Origin: origin },
        })
      ).status,
    ).toBe(403)
    await db.session.update({
      where: { id: owner.id },
      data: {
        updatedAt: new Date(
          Date.now() - (config.SESSION_ROTATE_SECONDS + 1) * 1000,
        ),
      },
    })
    const renew = await establish(auth)
    expect(renew.status).toBe(200)
    const refreshed = renew.headers.getSetCookie()[0]!.split(';')[0]!
    expect(refreshed).not.toBe(auth)
    expect((await history(auth)).status).toBe(401)
    expect((await establish(auth)).status).toBe(409)
    expect(
      await sessionService.authenticate(
        readSessionCookie(refreshed, 'soundfetch_session'),
      ),
    ).toBe(owner.id)
    auth = refreshed
    const data = {
      trackId: 'owned_' + trackId,
      sourceId: 'owned_' + sourceId,
      format: 'mp3',
      quality: 128,
    }
    const create = (key: string, body = data, cookie = auth) =>
      fetch(base + '/downloads', {
        method: 'POST',
        headers: {
          ...csrf,
          Cookie: cookie,
          'Idempotency-Key': key,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      })
    expect((await create(randomUUID(), { ...data, quality: 320 })).status).toBe(
      400,
    )
    const key = randomUUID()
    const accepted = await create(key)
    expect(accepted.status).toBe(202)
    const jobId: string = (await accepted.json()).data.id
    expect((await (await create(key)).json()).data.id).toBe(jobId)
    expect((await create(key, { ...data, quality: 192 })).status).toBe(409)
    const second = await create(randomUUID())
    expect(second.status).toBe(202)
    const secondId: string = (await second.json()).data.id
    expect((await create(randomUUID())).status).toBe(429)
    expect(
      (
        await (
          await fetch(base + '/downloads/' + secondId + '/cancel', {
            method: 'POST',
            headers: { ...csrf, Cookie: auth },
          })
        ).json()
      ).data.status,
    ).toBe('cancelled')
    const ffprobe = process.env.FFPROBE_PATH ?? 'ffprobe'
    worker = runDownloadWorker(
      db,
      queues,
      storage,
      owned,
      mediaProcessor({ ffmpeg: process.env.FFMPEG_PATH ?? 'ffmpeg', ffprobe }),
    )
    const path = '/downloads/' + jobId
    const remove = (cookie: string, id?: string) =>
      fetch(base + '/history' + (id ? '/' + id : ''), {
        method: 'DELETE',
        headers: { ...csrf, Cookie: cookie },
      })
    expect(
      (await fetch(base + path, { headers: { Cookie: stranger } })).status,
    ).toBe(404)
    expect(
      (
        await fetch(base + path + '/cancel', {
          method: 'POST',
          headers: { ...csrf, Cookie: stranger },
        })
      ).status,
    ).toBe(404)
    expect((await remove(stranger, jobId)).status).toBe(404)
    expect(
      (
        await fetch(base + '/history', {
          method: 'DELETE',
          headers: { Origin: origin, Cookie: auth },
        })
      ).status,
    ).toBe(403)
    expect(
      (
        await fetch(base + '/history', {
          method: 'DELETE',
          headers: { ...csrf, Origin: 'https://outside.example', Cookie: auth },
        })
      ).status,
    ).toBe(403)
    expect(
      (
        await fetch(base + '/history', {
          method: 'DELETE',
          headers: { ...csrf, 'Sec-Fetch-Site': 'same-site', Cookie: auth },
        })
      ).status,
    ).toBe(403)
    expect((await history(auth, '?limit=0')).status).toBe(400)
    const first = (await (await history(auth, '?limit=1')).json()).data
    expect(first.items).toEqual([
      expect.objectContaining({ id: secondId, status: 'cancelled' }),
    ])
    expect(first.nextCursor).toEqual(expect.any(String))
    const next = (
      await (await history(auth, '?limit=1&cursor=' + first.nextCursor)).json()
    ).data
    expect(next.items).toEqual([expect.objectContaining({ id: jobId })])
    expect(next.nextCursor).toBeNull()
    expect(
      (await (await history(stranger, '?cursor=' + first.nextCursor)).json())
        .data.items,
    ).toEqual([])
    expect((await remove(auth, secondId)).status).toBe(200)
    expect(
      (
        await fetch(base + '/downloads/' + secondId, {
          headers: { Cookie: auth },
        })
      ).status,
    ).toBe(404)
    await expect
      .poll(
        async () =>
          (
            await (
              await fetch(base + path, { headers: { Cookie: auth } })
            ).json()
          ).data.status,
        { timeout: 12000 },
      )
      .toBe('ready')
    expect((await fetch(base + path + '/file')).status).toBe(401)
    expect(
      (
        await fetch(base + path + '/file', {
          headers: { Cookie: stranger },
        })
      ).status,
    ).toBe(404)
    const endpoint = () =>
      fetch(base + path + '/file', { headers: { Cookie: auth } })
    const sign = await endpoint()
    expect(sign.status).toBe(200)
    const signed: string = (await sign.json()).data.url
    const object = new URL(signed)
    object.search = ''
    expect((await fetch(object)).ok).toBe(false)
    const result = await fetch(signed)
    expect(result.status).toBe(200)
    expect(result.headers.get('content-type')).toContain('audio/mpeg')
    expect(result.headers.get('content-disposition')).toContain('attachment')
    const output = join(folder, 'result.mp3')
    await writeFile(output, Buffer.from(await result.arrayBuffer()))
    const inspected = spawnSync(
      ffprobe,
      [
        '-v',
        'error',
        '-show_entries',
        'stream=codec_name',
        '-of',
        'csv=p=0',
        output,
      ],
      { encoding: 'utf8' },
    )
    expect(inspected.status).toBe(0)
    expect(inspected.stdout.trim()).toBe('mp3')
    const decoded = spawnSync(process.env.FFMPEG_PATH ?? 'ffmpeg', [
      '-nostdin',
      '-v',
      'error',
      '-xerror',
      '-i',
      output,
      '-f',
      'null',
      '-',
    ])
    expect(decoded.status).toBe(0)
    const preview = base + '/media/owned_' + sourceId
    await writeFile(
      join(folder, sourceId + '.preview.mp3'),
      await readFile(output),
    )
    expect((await fetch(preview)).status).toBe(404)
    await db.sourceLicense.updateMany({
      where: { sourceId },
      data: { permitsPreview: true },
    })
    const audio = await fetch(preview, { headers: { Range: 'bytes=0-255' } })
    expect(audio.status).toBe(206)
    expect(
      (await fetch(preview, { headers: { Range: 'bytes=0-1,4-8' } })).status,
    ).toBe(416)
    expect(audio.headers.get('cache-control')).toBe('private, no-store')
    expect(audio.headers.get('content-type')).toContain('audio/mpeg')
    if (process.env.TEST_PIPELINE_BROWSER === 'true') {
      const browser = await chromium.launch()
      try {
        const browserSession = await browser.newContext({
          viewport: { width: 390, height: 850 },
        })
        const page = await browserSession.newPage()
        page.setDefaultTimeout(7000)
        const webUrl = new URL(base).origin
        await page.goto(webUrl)
        const search = page.getByRole('searchbox')
        await search.fill('Original pipeline tone')
        await page.getByRole('button', { name: 'Search', exact: true }).click()
        await page
          .getByRole('button', { name: /Original pipeline tone/ })
          .click()
        const dialog = page.getByRole('dialog')
        const player = dialog.locator('audio')
        await player.evaluate(async (element) => {
          const audio = element as HTMLAudioElement
          await audio.play()
        })
        const acceptedJob = page.waitForResponse(
          (response) =>
            response.url() === base + '/downloads' && response.status() === 202,
        )
        await dialog.getByRole('button', { name: 'Request MP3' }).click()
        expect(await (await acceptedJob).finished()).toBeNull()
        const browserCookie = (await page.context().cookies()).find(
          (cookie) => cookie.name === 'soundfetch_session',
        )!
        expect(browserCookie.httpOnly).toBe(true)
        expect(await page.evaluate(() => document.cookie)).not.toContain(
          'soundfetch_session',
        )
        sessions.push(await sessionService.authenticate(browserCookie.value))
        await page.context().setOffline(true)
        await page.getByText('You’re offline.', { exact: false }).waitFor()
        await page.context().setOffline(false)
        await dialog.getByRole('status').filter({ hasText: 'READY' }).waitFor()
        const file = page.waitForEvent('download')
        await dialog.getByRole('button', { name: 'Save MP3' }).click()
        const saved = await file
        expect(saved.suggestedFilename()).toBe('soundfetch.mp3')
        expect(await readFile(await saved.path())).toEqual(
          await readFile(output),
        )
        const mountedAudio = await player.elementHandle()
        await dialog.getByRole('button', { name: 'Close', exact: true }).click()
        await dialog.waitFor({ state: 'detached' })
        expect(
          await mountedAudio?.evaluate((el) => el.getAttribute('src')),
        ).toBeNull()
        await page
          .getByRole('navigation', { name: 'Main navigation' })
          .getByRole('link', { name: 'Downloads' })
          .click()
        await page
          .getByRole('heading', { name: 'Original pipeline tone' })
          .waitFor()
        const anotherTab = await browserSession.newPage()
        anotherTab.setDefaultTimeout(7000)
        await anotherTab.goto(webUrl + '/downloads')
        await anotherTab
          .getByRole('heading', { name: 'Original pipeline tone' })
          .waitFor()
        await anotherTab.close()
        const privateContext = await browser.newContext()
        const privatePage = await privateContext.newPage()
        privatePage.setDefaultTimeout(7000)
        await privatePage.goto(webUrl + '/downloads')
        await privatePage.getByText('No downloads yet').waitFor()
        await privateContext.close()
        await page
          .getByRole('button', {
            name: 'Remove Original pipeline tone from history',
          })
          .click()
        await page.getByRole('button', { name: 'Confirm remove' }).click()
        await page.getByText('No downloads yet').waitFor()
        await page.goto(
          webUrl +
            '/search?q=' +
            encodeURIComponent(
              'https://open.spotify.com/track/0123456789012345678901',
            ),
        )
        await page
          .getByText('Spotify track identification is disabled.')
          .waitFor()
      } finally {
        await browser.close()
      }
    }
    await writeFile(sourcePath, 'This is not a WAV file.')
    const malformed = await create(randomUUID())
    expect(malformed.status).toBe(202)
    const malformedId: string = (await malformed.json()).data.id
    await expect
      .poll(
        async () =>
          (
            await db.downloadJob.findUniqueOrThrow({
              where: { id: malformedId },
            })
          ).status,
        { timeout: 8000 },
      )
      .toBe('FAILED')
    expect(
      (await db.downloadJob.findUniqueOrThrow({ where: { id: malformedId } }))
        .failureCode,
    ).toBe('INVALID_MEDIA')
    await writeFile(sourcePath, originalTone())
    await db.rightsRevocation.create({
      data: {
        sourceId,
        reasonCode: 'TEST',
        evidenceReference: 'test revocation',
        effectiveAt: new Date(),
      },
    })
    expect((await endpoint()).status).toBe(403)
    expect((await fetch(preview)).status).toBe(404)
    await db.rightsRevocation.deleteMany({ where: { sourceId } })
    await db.downloadJob.update({
      where: { id: jobId },
      data: { expiresAt: new Date(Date.now() + 2600) },
    })
    const ephemeral = await endpoint()
    const ephemeralUrl: string = (await ephemeral.json()).data.url
    await new Promise((resolve) => setTimeout(resolve, 3100))
    expect((await endpoint()).status).toBe(410)
    expect((await fetch(ephemeralUrl)).ok).toBe(false)
    await worker.maintain()
    expect(
      (await db.downloadJob.findUniqueOrThrow({ where: { id: jobId } })).status,
    ).toBe('EXPIRED')
    expect(
      (await db.downloadJob.findUniqueOrThrow({ where: { id: jobId } }))
        .objectKey,
    ).toBeNull()
    const last = await create(randomUUID())
    expect(last.status).toBe(202)
    const lastId: string = (await last.json()).data.id
    const otherJob = await create(randomUUID(), data, stranger)
    expect(otherJob.status).toBe(202)
    const otherId: string = (await otherJob.json()).data.id
    await db.usageQuota.create({
      data: {
        sessionId: owner.id,
        resource: 'test',
        windowStart: new Date(),
        windowEnd: new Date(Date.now() + 60000),
        limit: 10,
        used: 1,
      },
    })
    expect((await remove(auth)).status).toBe(200)
    expect((await endpoint()).status).toBe(404)
    expect((await (await history(auth)).json()).data.items).toEqual([])
    expect(await db.downloadJob.findUnique({ where: { id: lastId } })).toEqual(
      expect.objectContaining({ hiddenAt: expect.any(Date) }),
    )
    await db.session.update({
      where: { id: owner.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    })
    expect((await history(auth)).status).toBe(401)
    expect((await endpoint()).status).toBe(401)
    await worker.maintain()
    expect(await db.session.findUnique({ where: { id: owner.id } })).toBeNull()
    expect(await db.downloadJob.count({ where: { sessionId: owner.id } })).toBe(
      0,
    )
    expect(await db.usageQuota.count({ where: { sessionId: owner.id } })).toBe(
      0,
    )
    expect((await (await history(stranger)).json()).data.items).toEqual([
      expect.objectContaining({ id: otherId }),
    ])
  } finally {
    if (worker) await worker.close()
    if (server.listening)
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      )
    try {
      const jobs = await db.downloadJob.findMany({ where: { sourceId } })
      for (const job of jobs)
        if (job.objectKey) await storage.remove(job.objectKey)
      await db.downloadHistory.deleteMany({
        where: { sessionId: { in: sessions } },
      })
      await db.downloadJob.deleteMany({ where: { sourceId } })
      await db.rightsRevocation.deleteMany({ where: { sourceId } })
      await db.sourceLicense.deleteMany({ where: { sourceId } })
      await db.audioSource.deleteMany({ where: { id: sourceId } })
      await db.catalogTrack.deleteMany({ where: { id: trackId } })
      await db.session.deleteMany({ where: { id: { in: sessions } } })
      await queues.queue.obliterate({ force: true })
      await queues.dead.obliterate({ force: true })
    } finally {
      await queues.close()
      storage.close()
      await db.$disconnect()
      await rm(folder, { recursive: true, force: true })
    }
  }
})

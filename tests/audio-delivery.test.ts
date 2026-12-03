import { randomUUID } from 'node:crypto'
import { mkdtemp, writeFile, unlink, rmdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { expect, it } from 'vitest'
import { createApp } from '../apps/api/src/app.js'
import { readApiConfig } from '../apps/api/src/config/env.js'
import {
  ownedCatalog,
  type OwnedAsset,
} from '../apps/api/src/providers/owned-audio.js'
import { createHealthService } from '../apps/api/src/services/health.js'
import { createSearch } from '../apps/api/src/services/search.js'
import { createAudioSources } from '../apps/api/src/services/audio-sources.js'
import { defaultMatchThresholds } from '../apps/api/src/services/recording-match.js'
import { originalTone } from './fixtures/original-tone.js'

it('searches a licensed recording and downloads its original WAV through the HTTP API', async () => {
  const config = readApiConfig({
    DATABASE_URL: 'postgresql://localhost/test',
    REDIS_URL: 'redis://localhost:6379',
  })
  const directory = await mkdtemp(join(tmpdir(), 'soundfetch-original-'))
  const trackId = randomUUID(),
    sourceId = randomUUID(),
    filename = sourceId + '.wav'
  const track = {
    id: 'owned_' + trackId,
    provider: 'owned' as const,
    providerTrackId: trackId,
    title: 'Original tone',
    artist: 'SoundFetch',
    album: null,
    artwork: null,
    durationMs: 100,
    version: null,
    isrc: null,
    releaseDate: null,
    featuredArtists: [],
    sourceUrl: '/api/v1/tracks/owned_' + trackId,
    attribution: 'SoundFetch',
  }
  const grant = {
    reference: 'CC0-1.0',
    provenance: 'Generated original tone',
    territories: ['*'],
    download: true,
    transcoding: false,
    revoked: false,
  }
  const asset: OwnedAsset = { id: sourceId, filename, track, licenses: [grant] }
  const owned = ownedCatalog(
    {
      search: async () => ({ tracks: [track], assets: [asset] }),
      track: async (id) => (id === trackId ? track : null),
      asset: async (id) => (id === sourceId ? asset : null),
    },
    directory,
  )
  const search = createSearch([owned.metadata], {
    get: async () => null,
    set: async () => {},
  })
  const audio = createAudioSources(
    search,
    [owned.audio],
    defaultMatchThresholds,
  )
  const health = createHealthService({
    database: async () => true,
    redis: async () => true,
  })
  const server = createServer(
    createApp(config, health, search, undefined, audio),
  )
  try {
    const bytes = originalTone()
    await writeFile(join(directory, filename), bytes)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const address = server.address()
    if (!address || typeof address === 'string')
      throw new Error('Missing loopback server address')
    const base = 'http://127.0.0.1:' + address.port + '/api/v1'
    const result = await fetch(base + '/search?q=Original+tone')
    const selected = (await result.json()).data.items[0]
    expect(selected.id).toBe(track.id)
    const sources = await fetch(base + '/tracks/' + selected.id + '/sources')
    const source = (await sources.json()).data.items[0]
    expect(source).toMatchObject({
      id: 'owned_' + sourceId,
      downloadAllowed: true,
      match: 'high-confidence',
      license: 'CC0-1.0',
    })
    const target =
      base + '/tracks/' + selected.id + '/sources/' + source.id + '/download'
    const downloaded = await fetch(target)
    expect(downloaded.status).toBe(200)
    expect(downloaded.headers.get('Content-Disposition')).toContain(
      'attachment',
    )
    expect(Buffer.from(await downloaded.arrayBuffer())).toEqual(bytes)
    grant.revoked = true
    expect((await fetch(target)).status).toBe(403)
    grant.revoked = false
    await unlink(join(directory, filename))
    expect((await fetch(target)).status).toBe(403)
    expect(
      (await fetch(target + '?url=https%3A%2F%2Fexample.org')).status,
    ).toBe(400)
  } finally {
    if (server.listening)
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      )
    await rmdir(directory).catch(async () => {
      await unlink(join(directory, filename))
      await rmdir(directory)
    })
  }
})

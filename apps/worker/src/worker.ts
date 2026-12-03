import {
  createDatabase,
  createOwnedRepository,
  ownedCatalog,
  downloadQueues,
  createStorage,
  storageConfig,
  runDownloadWorker,
} from '@soundfetch/api/pipeline'
import { readWorkerConfig } from './config.js'
import { mediaProcessor } from './media.js'
const config = readWorkerConfig(process.env)
const root = config.OWNED_AUDIO_ROOT
if (!root) throw new Error('OWNED_AUDIO_ROOT is required for the audio worker.')
if (
  process.env.NODE_ENV === 'production' &&
  (!config.MEDIA_LAUNCHER ||
    process.getuid?.() === 0 ||
    process.platform !== 'linux')
)
  throw new Error(
    'Production requires the Linux media sandbox and a non-root worker.',
  )
const db = createDatabase(config.DATABASE_URL)
const queues = downloadQueues(config.REDIS_URL, config.REDIS_NAMESPACE)
const storage = createStorage(storageConfig.parse(config))
const owned = ownedCatalog(createOwnedRepository(db), root)
const worker = runDownloadWorker(
  db,
  queues,
  storage,
  owned,
  mediaProcessor({
    ffmpeg: config.FFMPEG_PATH,
    ffprobe: config.FFPROBE_PATH,
    launcher: config.MEDIA_LAUNCHER,
  }),
  config.MEDIA_TEMP_ROOT,
)
async function stop() {
  try {
    await worker.close()
    await queues.close()
    await db.$disconnect()
    storage.close()
  } catch {
    console.error('Audio worker shutdown failed')
    process.exitCode = 1
  }
}
for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.once(signal, () => {
    void stop()
  })

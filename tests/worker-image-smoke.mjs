import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { originalTone } from './fixtures/original-tone.ts'

assert.equal(process.getuid(), 1000)
assert.equal(process.version, 'v24.23.0')
await import('/app/node_modules/@soundfetch/api/dist/pipeline-runtime.js')
const { mediaProcessor } = await import('/app/dist/media.js')
const ffmpeg = '/usr/bin/ffmpeg'
const ffprobe = '/usr/bin/ffprobe'
const launcher = '/usr/local/bin/media-sandbox'
const directory = await mkdtemp('/tmp/soundfetch-smoke-')
const sourcePath = join(directory, 'tone.wav')
await writeFile(sourcePath, originalTone(0.25))
const run = (args) =>
  execFileSync(launcher, [ffmpeg, ...args], {
    cwd: directory,
    encoding: 'utf8',
    timeout: 10000,
  })
assert.match(run(['-version']), /^ffmpeg version 9\.1\b/)
assert.doesNotMatch(run(['-protocols']), /\b(?:https?|tcp|udp)\b/)
assert.doesNotMatch(run(['-filters']), /\b(?:deband|sendcmd|zmq)\b/)
const processAudio = mediaProcessor({ ffmpeg, ffprobe, launcher })
const options = {
  directory,
  bitrate: 128,
  signal: AbortSignal.timeout(10000),
  stage: async () => {},
}
const mp3 = await processAudio({ ...options, format: 'wav', sourcePath })
const kept = await processAudio({ ...options, format: 'mp3', sourcePath: mp3 })
assert.deepEqual(await readFile(kept), await readFile(mp3))
run(['-v', 'error', '-xerror', '-i', mp3, '-f', 'null', '-'])
console.log('Sandboxed WAV conversion and MP3 validation passed')

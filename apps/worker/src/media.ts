import { constants, createWriteStream } from 'node:fs'
import { open, lstat, stat } from 'node:fs/promises'
import { join, dirname, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { UnrecoverableError } from 'bullmq'
import { z } from 'zod'
import type { MediaInput } from '@soundfetch/api/pipeline'

const maxBytes = 40 * 1024 * 1024
const maxSeconds = 1800
const probeSchema = z.object({
  streams: z.tuple([
    z.object({
      codec_type: z.literal('audio'),
      codec_name: z.string(),
      channels: z.int().min(1).max(2),
    }),
  ]),
  format: z.object({
    format_name: z.string(),
    duration: z.coerce.number().positive().max(maxSeconds),
  }),
})
interface Tools {
  ffmpeg: string
  ffprobe: string
  launcher?: string | undefined
}
export function mediaProcessor(tools: Tools) {
  function exec(
    program: string,
    args: string[],
    cwd: string,
    signal: AbortSignal,
    onChunk?: (line: string) => void,
  ) {
    return new Promise<string>((resolve, reject) => {
      const child = spawn(
        tools.launcher ?? program,
        tools.launcher ? [program, ...args] : args,
        {
          cwd,
          windowsHide: true,
          shell: false,
          signal,
          killSignal: 'SIGKILL',
          env: {
            PATH: process.env.PATH ?? '',
            ...(process.platform === 'win32' && process.env.SystemRoot
              ? { SystemRoot: process.env.SystemRoot }
              : {}),
          },
          stdio: ['ignore', 'pipe', 'ignore'],
        },
      )
      let output = ''
      let failure: Error | undefined
      child.stdout.setEncoding('utf8')
      child.stdout.on('data', (chunk: string) => {
        if (output.length + chunk.length > 65536) {
          failure = new UnrecoverableError('INVALID_MEDIA')
          child.kill('SIGKILL')
          return
        }
        output += chunk
        onChunk?.(output)
      })
      child.on('error', (error) => {
        failure = error
      })
      child.on('close', (code) => {
        if (failure) reject(failure)
        else if (code === 0) resolve(output)
        else
          reject(
            code === 125
              ? new Error('MEDIA_SANDBOX_UNAVAILABLE')
              : new UnrecoverableError('INVALID_MEDIA'),
          )
      })
    })
  }
  async function inspect(
    path: string,
    format: 'wav' | 'mp3',
    directory: string,
    signal: AbortSignal,
  ) {
    const text = await exec(
      tools.ffprobe,
      [
        '-v',
        'error',
        '-protocol_whitelist',
        'file,pipe',
        '-format_whitelist',
        format,
        '-show_entries',
        'stream=codec_type,codec_name,channels:format=format_name,duration',
        '-of',
        'json',
        path,
      ],
      directory,
      signal,
    )
    const result = probeSchema.safeParse(JSON.parse(text))
    if (
      !result.success ||
      result.data.format.format_name !== format ||
      (format === 'mp3'
        ? result.data.streams[0].codec_name !== 'mp3'
        : !/^pcm_[a-z0-9_]+$/.test(result.data.streams[0].codec_name))
    )
      throw new UnrecoverableError('INVALID_MEDIA')
    return result.data.format.duration
  }
  return async ({
    sourcePath,
    format,
    directory,
    bitrate,
    signal,
    stage,
  }: MediaInput) => {
    if (![128, 192].includes(bitrate))
      throw new UnrecoverableError('INVALID_FORMAT')
    if (dirname(resolve(directory)) === resolve(directory))
      throw new UnrecoverableError('INVALID_MEDIA')
    const input = join(directory, randomUUID() + '.' + format)
    const output = join(directory, randomUUID() + '.mp3')
    const before = await lstat(sourcePath)
    if (!before.isFile() || before.isSymbolicLink())
      throw new UnrecoverableError('INVALID_MEDIA')
    const handle = await open(
      sourcePath,
      constants.O_RDONLY |
        (constants.O_NOFOLLOW ?? 0) |
        (constants.O_NONBLOCK ?? 0),
    )
    try {
      const file = await handle.stat()
      if (
        !file.isFile() ||
        file.dev !== before.dev ||
        file.ino !== before.ino ||
        file.size > maxBytes
      )
        throw new UnrecoverableError('INVALID_MEDIA')
      let bytes = 0
      await pipeline(
        handle.createReadStream({ autoClose: false }),
        new Transform({
          transform(chunk: Buffer, _encoding, callback) {
            bytes += chunk.length
            if (bytes > maxBytes)
              callback(new UnrecoverableError('MEDIA_TOO_LARGE'))
            else callback(null, chunk)
          },
        }),
        createWriteStream(input, { flags: 'wx', mode: 0o600 }),
        { signal },
      )
    } finally {
      await handle.close()
    }
    await stage('VALIDATING', 20)
    const seconds = await inspect(input, format, directory, signal)
    await stage('PROCESSING', 30)
    let latest = 30
    let progressWrite = Promise.resolve()
    let progressError: unknown
    try {
      await exec(
        tools.ffmpeg,
        [
          '-nostdin',
          '-hide_banner',
          '-v',
          'error',
          '-xerror',
          '-protocol_whitelist',
          'file,pipe',
          '-format_whitelist',
          format,
          '-threads',
          '1',
          '-i',
          input,
          '-map',
          '0:a:0',
          '-vn',
          '-sn',
          '-dn',
          '-map_metadata',
          '-1',
          '-map_chapters',
          '-1',
          '-threads',
          '1',
          '-progress',
          'pipe:1',
          '-nostats',
          ...(format === 'mp3'
            ? ['-f', 'null', '-']
            : [
                '-c:a',
                'libmp3lame',
                '-b:a',
                bitrate + 'k',
                '-fs',
                String(maxBytes),
                '-f',
                'mp3',
                '-n',
                output,
              ]),
        ],
        directory,
        signal,
        (text) => {
          const last = [...text.matchAll(/^out_time_us=(\d+)$/gm)].at(-1)
          const next = last
            ? Math.min(
                85,
                30 + Math.floor((Number(last[1]) / 1e6 / seconds) * 55),
              )
            : latest
          if (next >= latest + 5) {
            latest = next
            progressWrite = progressWrite
              .then(() => stage('PROCESSING', next))
              .catch((error) => {
                progressError = error
              })
          }
        },
      )
    } finally {
      await progressWrite
    }
    if (progressError) throw progressError
    signal.throwIfAborted()
    if (format === 'mp3') return input
    const size = (await stat(output)).size
    if (size <= 0 || size >= maxBytes)
      throw new UnrecoverableError('INVALID_MEDIA')
    const converted = await inspect(output, 'mp3', directory, signal)
    if (Math.abs(converted - seconds) > 1)
      throw new UnrecoverableError('INVALID_MEDIA')
    return output
  }
}

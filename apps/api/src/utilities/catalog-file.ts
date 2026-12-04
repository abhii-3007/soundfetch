import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import type { Request, Response } from 'express'
import { z } from 'zod'
import { ApiError } from './errors.js'

const byteRange = z
  .string()
  .max(96)
  .regex(/^bytes=(?:\d+-\d*|-\d+)$/)
const missing = () =>
  new ApiError(404, 'MEDIA_UNAVAILABLE', 'Catalog audio is unavailable.')

export async function sendCatalogFile(
  req: Request,
  res: Response,
  path: string,
  {
    attachment,
    mime,
    maxBytes,
  }: { attachment?: string; mime: string; maxBytes: number },
  signal: AbortSignal,
) {
  try {
    const before = await lstat(path)
    if (!before.isFile()) throw missing()
    const handle = await open(
      path,
      constants.O_RDONLY |
        (constants.O_NOFOLLOW ?? 0) |
        (constants.O_NONBLOCK ?? 0),
    )
    try {
      const file = await handle.stat()
      if (
        !file.isFile() ||
        file.ino !== before.ino ||
        file.dev !== before.dev ||
        !file.size ||
        file.size > maxBytes
      )
        throw missing()
      signal.throwIfAborted()
      let start = 0
      let end = file.size - 1
      if (!attachment) {
        res.set('Accept-Ranges', 'bytes')
        const header = req.get('Range')
        if (header !== undefined) {
          const range = byteRange.safeParse(header).success
            ? req.range(file.size)
            : undefined
          if (!range || typeof range === 'number' || range.length !== 1) {
            res.set('Content-Range', 'bytes */' + file.size)
            throw new ApiError(
              416,
              'INVALID_RANGE',
              'Requested audio range is unavailable.',
            )
          }
          ;({ start, end } = range[0]!)
          res
            .status(206)
            .set(
              'Content-Range',
              'bytes ' + start + '-' + end + '/' + file.size,
            )
        }
      }
      if (attachment) res.attachment(attachment)
      res.type(mime).set({
        'Content-Length': String(end - start + 1),
        'Cache-Control': 'private, no-store',
      })
      if (req.method === 'HEAD') res.end()
      else
        await pipeline(
          handle.createReadStream({ autoClose: false, start, end }),
          res,
          { signal },
        )
    } finally {
      await handle.close()
    }
  } catch (error) {
    if (
      error instanceof Error &&
      'code' in error &&
      ['ENOENT', 'ENOTDIR', 'ELOOP'].includes(String(error.code))
    )
      throw missing()
    throw error
  }
}

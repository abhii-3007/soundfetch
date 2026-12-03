import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { createReadStream } from 'node:fs'
import { z } from 'zod'

export const storageConfig = z.object({
  S3_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/),
  S3_REGION: z.string().min(1),
  S3_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
  S3_PUBLIC_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
})
export function createStorage(config: z.infer<typeof storageConfig>) {
  const base = {
    region: config.S3_REGION,
    forcePathStyle: !!config.S3_ENDPOINT,
    maxAttempts: 2,
  }
  const internal = new S3Client({
    ...base,
    ...(config.S3_ENDPOINT ? { endpoint: config.S3_ENDPOINT } : {}),
  })
  const signer = config.S3_PUBLIC_ENDPOINT
    ? new S3Client({
        ...base,
        forcePathStyle: true,
        endpoint: config.S3_PUBLIC_ENDPOINT,
      })
    : internal
  const Bucket = config.S3_BUCKET
  return {
    async upload(Key: string, path: string, size: number, signal: AbortSignal) {
      const body = createReadStream(path)
      try {
        await internal.send(
          new PutObjectCommand({
            Bucket,
            Key,
            Body: body,
            ContentLength: size,
            ContentType: 'audio/mpeg',
            ContentDisposition: 'attachment; filename="soundfetch.mp3"',
            CacheControl: 'private, no-store',
          }),
          { abortSignal: signal },
        )
      } finally {
        body.destroy()
      }
    },
    async remove(Key: string) {
      await internal.send(new DeleteObjectCommand({ Bucket, Key }), {
        abortSignal: AbortSignal.timeout(5000),
      })
    },
    sign(Key: string, expiresIn: number) {
      return getSignedUrl(signer, new GetObjectCommand({ Bucket, Key }), {
        expiresIn,
      })
    },
    close() {
      internal.destroy()
      if (signer !== internal) signer.destroy()
    },
  }
}
export type DownloadStorage = ReturnType<typeof createStorage>

import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { createReadStream } from 'node:fs'
import { z } from 'zod'

const endpoint = z.url({ protocol: /^https?$/ }).refine((value) => {
  const url = URL.parse(value)
  return (
    url &&
    !url.username &&
    !url.password &&
    !url.search &&
    !url.hash &&
    url.pathname === '/'
  )
})
export const storageConfig = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).optional(),
    S3_BUCKET: z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/),
    S3_REGION: z.string().regex(/^[a-z0-9-]{1,32}$/),
    S3_ENDPOINT: endpoint.optional(),
    S3_PUBLIC_ENDPOINT: endpoint.optional(),
  })
  .refine(
    (config) =>
      config.NODE_ENV !== 'production' ||
      [config.S3_ENDPOINT, config.S3_PUBLIC_ENDPOINT].every(
        (value) => !value || URL.parse(value)?.protocol === 'https:',
      ),
    { path: ['S3_ENDPOINT'], message: 'Production storage requires HTTPS' },
  )
export const temporaryObjectKey = z
  .string()
  .regex(/^temporary\/[a-f0-9-]{36}\/[a-f0-9-]{36}\.mp3$/)
const grantTtl = z.int().min(1).max(30)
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
      temporaryObjectKey.parse(Key)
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
      temporaryObjectKey.parse(Key)
      await internal.send(new DeleteObjectCommand({ Bucket, Key }), {
        abortSignal: AbortSignal.timeout(5000),
      })
    },
    sign(Key: string, expiresIn: number) {
      temporaryObjectKey.parse(Key)
      grantTtl.parse(expiresIn)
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

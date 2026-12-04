import { z } from 'zod'

const workerEnv = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).optional(),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/, hostname: /.+/ }),
    REDIS_URL: z.url({ protocol: /^rediss?$/, hostname: /.+/ }),
    S3_ENDPOINT: z.url({ protocol: /^https?$/, hostname: /.+/ }).optional(),
    S3_REGION: z.string().trim().min(1),
    S3_BUCKET: z
      .string()
      .min(3)
      .max(63)
      .regex(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])$/),
    AWS_ACCESS_KEY_ID: z.string().min(1).optional(),
    AWS_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    FFMPEG_PATH: z.string().trim().min(1).default('ffmpeg'),
    FFPROBE_PATH: z.string().trim().min(1).default('ffprobe'),
    MEDIA_LAUNCHER: z.string().trim().min(1).optional(),
    MEDIA_TEMP_ROOT: z.string().trim().min(1).optional(),
    OWNED_AUDIO_ROOT: z.string().trim().min(1).optional(),
    REDIS_NAMESPACE: z
      .string()
      .regex(/^[a-z0-9-]{1,40}$/)
      .default('soundfetch-dev'),
    S3_PUBLIC_ENDPOINT: z.url({ protocol: /^https?$/ }).optional(),
  })
  .refine(
    (env) =>
      Boolean(env.AWS_ACCESS_KEY_ID) === Boolean(env.AWS_SECRET_ACCESS_KEY),
    {
      path: ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY'],
      message: 'Provide both or neither',
    },
  )

export function readWorkerConfig(env: NodeJS.ProcessEnv) {
  if (env.NODE_ENV === 'production' && env.NODE_TLS_REJECT_UNAUTHORIZED === '0')
    throw new Error('Production requires TLS certificate verification')
  const result = workerEnv.safeParse(env)
  if (!result.success) {
    throw new Error(
      'Invalid worker configuration: ' +
        result.error.issues.map(({ path }) => path.join('.')).join(', '),
    )
  }

  return result.data
}

import { isIP } from 'node:net'
import { z } from 'zod'
const integer = (value: number, max: number) =>
  z.coerce.number().int().min(1).max(max).default(value)
const schema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    API_HOST: z
      .string()
      .refine((v) => isIP(v) !== 0)
      .default('127.0.0.1'),
    API_PORT: integer(3000, 65535),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/, hostname: /.+/ }),
    REDIS_URL: z.url({ protocol: /^rediss?$/, hostname: /.+/ }),
    REDIS_NAMESPACE: z
      .string()
      .regex(/^[a-z0-9-]{1,40}$/)
      .default('soundfetch-dev'),
    CORS_ORIGINS: z
      .string()
      .default('http://127.0.0.1:5173')
      .transform((v) => v.split(','))
      .pipe(
        z
          .array(
            z.string().refine((v) => {
              try {
                const u = new URL(v)
                return (
                  ['http:', 'https:'].includes(u.protocol) && u.origin === v
                )
              } catch {
                return false
              }
            }),
          )
          .min(1),
      ),
    REQUEST_TIMEOUT_MS: integer(10000, 120000),
    BODY_LIMIT_BYTES: integer(16384, 1048576),
    SESSION_TTL_SECONDS: integer(86400, 604800),
    SESSION_ROTATE_SECONDS: integer(3600, 604800),
    SESSION_RATE_KEY: z
      .string()
      .regex(/^[A-Za-z0-9_-]{43,128}$/)
      .optional(),
    SHUTDOWN_TIMEOUT_MS: integer(10000, 120000),
    MUSICBRAINZ_CONTACT: z.email().optional(),
    OWNED_AUDIO_ROOT: z.string().trim().min(1).optional(),
    JAMENDO_AUDIO_APPROVED: z.enum(['true', 'false']).default('false'),
    AUDIO_MATCH_HIGH: z.coerce.number().int().min(1).max(100).default(88),
    AUDIO_MATCH_POSSIBLE: z.coerce.number().int().min(1).max(100).default(56),
    SPOTIFY_RESOLVE_ENABLED: z.enum(['true', 'false']).default('false'),
    SPOTIFY_ACCESS_VERIFIED: z.enum(['true', 'false']).default('false'),
    SPOTIFY_CLIENT_ID: z
      .string()
      .regex(/^[A-Za-z0-9]{1,128}$/)
      .optional(),
    SPOTIFY_CLIENT_SECRET: z
      .string()
      .regex(/^[A-Za-z0-9]{1,256}$/)
      .optional(),
    SPOTIFY_MARKET: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .optional(),
    JAMENDO_CLIENT_ID: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,128}$/)
      .optional(),
    JAMENDO_APPROVED: z.enum(['true', 'false']).default('false'),
    JAMENDO_MIN_INTERVAL_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .max(60000)
      .default(1500),
  })
  .refine((env) => env.AUDIO_MATCH_POSSIBLE < env.AUDIO_MATCH_HIGH, {
    path: ['AUDIO_MATCH_HIGH'],
  })
  .refine(
    (env) =>
      env.JAMENDO_AUDIO_APPROVED === 'false' || env.JAMENDO_APPROVED === 'true',
    { path: ['JAMENDO_AUDIO_APPROVED'] },
  )
  .refine((env) => env.JAMENDO_APPROVED !== 'true' || !!env.JAMENDO_CLIENT_ID, {
    path: ['JAMENDO_CLIENT_ID'],
  })
  .refine(
    (v) =>
      v.NODE_ENV !== 'production' ||
      (v.CORS_ORIGINS.every((o) => o.startsWith('https://')) &&
        v.REDIS_NAMESPACE !== 'soundfetch-dev'),
    { path: ['NODE_ENV'] },
  )
export function readApiConfig(env: NodeJS.ProcessEnv) {
  if (env.NODE_ENV === 'production' && env.NODE_TLS_REJECT_UNAUTHORIZED === '0')
    throw new Error('Production requires TLS certificate verification')
  const result = schema.safeParse(env)
  if (!result.success)
    throw new Error(
      'Invalid API configuration: ' +
        result.error.issues.map((i) => i.path.join('.')).join(', '),
    )
  return result.data
}
export type ApiConfig = ReturnType<typeof readApiConfig>

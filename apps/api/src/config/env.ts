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
    SHUTDOWN_TIMEOUT_MS: integer(10000, 120000),
  })
  .refine(
    (v) =>
      v.NODE_ENV !== 'production' ||
      (v.CORS_ORIGINS.every((o) => o.startsWith('https://')) &&
        v.REDIS_NAMESPACE !== 'soundfetch-dev'),
    { path: ['NODE_ENV'] },
  )
export function readApiConfig(env: NodeJS.ProcessEnv) {
  const result = schema.safeParse(env)
  if (!result.success)
    throw new Error(
      'Invalid API configuration: ' +
        result.error.issues.map((i) => i.path.join('.')).join(', '),
    )
  return result.data
}
export type ApiConfig = ReturnType<typeof readApiConfig>

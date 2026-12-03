import { isIP } from 'node:net'
import { z } from 'zod'

const apiEnv = z.object({
  API_HOST: z
    .string()
    .refine((host) => isIP(host) !== 0)
    .default('127.0.0.1'),
  API_PORT: z
    .string()
    .regex(/^\d{1,5}$/)
    .transform(Number)
    .pipe(z.int().min(1).max(65535))
    .default(3000),
})

export function readApiConfig(env: NodeJS.ProcessEnv) {
  const result = apiEnv.safeParse(env)
  if (!result.success) {
    throw new Error(
      'Invalid API configuration: ' +
        result.error.issues.map(({ path }) => path.join('.')).join(', '),
    )
  }

  return result.data
}

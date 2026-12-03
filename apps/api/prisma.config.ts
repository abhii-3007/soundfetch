import { existsSync } from 'node:fs'
import { loadEnvFile } from 'node:process'
import { defineConfig } from 'prisma/config'
import { z } from 'zod'

const envFile = new URL('.env', import.meta.url)
if (existsSync(envFile)) loadEnvFile(envFile)

const databaseUrl = z
  .url({ protocol: /^postgres(ql)?$/, hostname: /.+/ })
  .optional()
  .safeParse(process.env.DATABASE_URL)
if (!databaseUrl.success)
  throw new Error('Invalid Prisma configuration: DATABASE_URL')

export default defineConfig({
  schema: 'prisma/schema.prisma',
  ...(databaseUrl.data ? { datasource: { url: databaseUrl.data } } : {}),
})

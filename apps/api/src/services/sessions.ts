import { createHash, randomBytes } from 'node:crypto'
import type { ApiConfig } from '../config/env.js'
import type { PrismaClient } from '../generated/prisma/client.js'
import { ApiError } from '../utilities/errors.js'

const credential = /^[A-Za-z0-9_-]{43}$/
const hash = (value: string) =>
  createHash('sha256')
    .update('cookie-v1:' + value)
    .digest('hex')
const mint = () => randomBytes(32).toString('base64url')
export const sessionRequired = () =>
  new ApiError(
    401,
    'SESSION_REQUIRED',
    'A current download session is required.',
  )
const changed = () =>
  new ApiError(
    409,
    'SESSION_CHANGED',
    'The session changed in another request. Try again.',
  )

export function readSessionCookie(header: string | undefined, name: string) {
  if (header === undefined) return undefined
  const values = header
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(name + '='))
  if (!values.length) return undefined
  const value = values[0]!.slice(name.length + 1)
  return values.length === 1 && credential.test(value) ? value : null
}

export function createSessions(
  db: PrismaClient,
  config: Pick<ApiConfig, 'SESSION_TTL_SECONDS' | 'SESSION_ROTATE_SECONDS'>,
) {
  async function lookup(token: string) {
    if (!credential.test(token)) return null
    return db.session.findUnique({ where: { tokenHash: hash(token) } })
  }
  return {
    async authenticate(token: string | null | undefined) {
      const row = token && (await lookup(token))
      if (!row || row.expiresAt <= new Date()) throw sessionRequired()
      return row.id
    },
    async establish(
      token: string | null | undefined,
      allowNew: () => Promise<boolean>,
    ) {
      const current = token && (await lookup(token))
      const now = new Date()
      if (current && current.expiresAt > now) {
        if (
          now.getTime() - current.updatedAt.getTime() <
          config.SESSION_ROTATE_SECONDS * 1000
        )
          return { expiresAt: current.expiresAt, created: false }
        const replacement = mint()
        const rotated = await db.session.updateMany({
          where: {
            id: current.id,
            tokenHash: current.tokenHash,
            expiresAt: { gt: now },
          },
          data: {
            tokenHash: hash(replacement),
            previousTokenHash: current.tokenHash,
          },
        })
        if (!rotated.count) throw changed()
        return {
          token: replacement,
          expiresAt: current.expiresAt,
          created: false,
        }
      }
      if (
        token &&
        !current &&
        (await db.session.findFirst({
          where: { previousTokenHash: hash(token), expiresAt: { gt: now } },
          select: { id: true },
        }))
      )
        throw changed()
      if (!(await allowNew()))
        throw new ApiError(
          429,
          'SESSION_LIMIT',
          'Too many new sessions from this connection.',
        )
      const replacement = mint()
      const expiresAt = new Date(Date.now() + config.SESSION_TTL_SECONDS * 1000)
      await db.session.create({
        data: { tokenHash: hash(replacement), expiresAt },
      })
      return { token: replacement, expiresAt, created: true }
    },
  }
}

export type Sessions = ReturnType<typeof createSessions>

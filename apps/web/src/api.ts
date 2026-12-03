import { z } from 'zod'
const id = z.string().regex(/^[\w-]{1,128}$/)
const label = z.string().min(1).max(500)
const asset = z.string().regex(/^\/api\/v1\/media\/[A-Za-z0-9_-]+$/)
const track = z.object({
  id,
  title: label,
  artist: label,
  album: label.nullable(),
  durationMs: z.int().nonnegative(),
  version: label.nullable(),
  attribution: label,
  artwork: asset.nullable(),
})
const source = z.object({
  id,
  name: label,
  downloadAllowed: z.boolean(),
  qualities: z.array(z.int().positive().max(320)),
  preview: asset.nullable(),
})
const job = z.object({
  id,
  title: label,
  artist: label,
  artwork: asset.nullable(),
  bytes: z.int().nonnegative().nullable(),
  format: label.nullable(),
  status: z.enum([
    'QUEUED',
    'AUTHORIZING',
    'FETCHING',
    'PROCESSING',
    'COMPLETED',
    'FAILED',
    'CANCELLED',
    'REVOKED',
  ]),
  canRetry: z.boolean(),
  canCancel: z.boolean(),
  file: asset.nullable(),
})
export type Track = z.infer<typeof track>
export type Source = z.infer<typeof source>
export type Job = z.infer<typeof job>
export function identify(input: string) {
  const q = input.trim()
  if (!q || q.length > 200)
    throw new Error(
      'Enter a song name or a Spotify track link of up to 200 characters.',
    )
  const match =
    /^https:\/\/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?track\/([a-zA-Z0-9]{22})\/?(?:\?[^#\s]*)?(?:#\S*)?$/i.exec(
      q,
    )
  if (match) return { type: 'spotify', q: match[1]! }
  if (/^(?:[a-z][\w+.-]*:|\/\/|www\.|open\.spotify\.com\/)/i.test(q))
    throw new Error('Use a Spotify track link or enter the song name.')
  return { type: 'song', q }
}
async function call<T>(
  path: string,
  schema: z.ZodType<T>,
  init: RequestInit = {},
): Promise<T> {
  let response: Response
  try {
    response = await fetch('/api/v1' + path, {
      ...init,
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
    })
  } catch {
    throw new Error('Could not connect. Check your connection and retry.')
  }
  if (
    !response.ok ||
    !response.headers.get('content-type')?.includes('application/json')
  )
    throw new Error(
      response.status === 403
        ? 'Permission was denied.'
        : 'The service is currently unavailable. Try again later.',
    )
  const parsed = z.object({ data: schema }).safeParse(await response.json())
  if (!parsed.success)
    throw new Error('The service returned an unreadable response.')
  return parsed.data.data
}
export const api = {
  report(fields: { contact: string; recording: string; details: string }) {
    return call('/rights-reports', z.object({ id }), {
      method: 'POST',
      body: JSON.stringify(fields),
    })
  },
  search(input: string, cursor: string | null, signal: AbortSignal) {
    const params = new URLSearchParams(identify(input))
    if (cursor) params.set('cursor', cursor)
    return call(
      '/search?' + params,
      z.object({
        items: z.array(track).max(100),
        nextCursor: z.string().min(1).max(512).nullable(),
      }),
      { signal },
    )
  },
  sources(trackId: string, signal: AbortSignal) {
    return call('/tracks/' + id.parse(trackId) + '/sources', z.array(source), {
      signal,
    })
  },
  create(trackId: string, sourceId: string, quality: number) {
    return call('/downloads', job, {
      method: 'POST',
      body: JSON.stringify({ trackId, sourceId, quality }),
    })
  },
  job(jobId: string, signal: AbortSignal) {
    return call('/downloads/' + id.parse(jobId), job, { signal })
  },
  history(signal: AbortSignal) {
    return call('/downloads', z.array(job), { signal })
  },
  action(jobId: string, action: 'retry' | 'cancel') {
    return call('/downloads/' + id.parse(jobId) + '/' + action, job, {
      method: 'POST',
    })
  },
  clear() {
    return call('/downloads/history', z.null(), { method: 'DELETE' })
  },
}
export const active = (job: Job) =>
  ['QUEUED', 'AUTHORIZING', 'FETCHING', 'PROCESSING'].includes(job.status)

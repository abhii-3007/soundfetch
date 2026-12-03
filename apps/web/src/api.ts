import { z } from 'zod'
import type { SearchPage, Track } from '@soundfetch/shared'
export type { Track }
const id = z.string().regex(/^[\w-]{1,128}$/)
const label = z.string().min(1).max(500)
const asset = z.string().regex(/^\/api\/v1\/media\/[A-Za-z0-9_-]+$/)
const provider = z.enum(['musicbrainz', 'jamendo', 'owned'])
const sourceLink = z
  .string()
  .regex(
    /^(?:https:\/\/(?:musicbrainz\.org\/recording\/[0-9a-f-]{36}|www\.jamendo\.com\/track\/\d+)|\/api\/v1\/tracks\/owned_[0-9a-f-]{36})$/i,
  )
const artwork = z.union([
  asset,
  z
    .string()
    .regex(
      /^https:\/\/coverartarchive\.org\/release\/[0-9a-f-]{36}\/front-250$/i,
    ),
])
const track: z.ZodType<Track> = z.object({
  id,
  provider,
  providerTrackId: id,
  title: label,
  artist: label,
  featuredArtists: z.array(label),
  album: label.nullable(),
  durationMs: z.int().nonnegative().nullable(),
  version: label.nullable(),
  attribution: label,
  artwork: artwork.nullable(),
  isrc: z.string().nullable(),
  releaseDate: z.string().nullable(),
  sourceUrl: sourceLink,
})
const searchPage: z.ZodType<SearchPage> = z.object({
  items: z.array(track).max(30),
  nextCursor: z.string().min(1).max(512).nullable(),
  partial: z.boolean(),
  unavailableProviders: z.array(provider),
})
const source = z.object({
  id,
  name: label,
  downloadAllowed: z.boolean(),
  canProcess: z.boolean(),
  qualities: z.array(z.int().positive().max(320)),
  preview: asset.nullable(),
  title: label,
  artist: label,
  album: label.nullable(),
  version: label.nullable(),
  durationMs: z.int().nonnegative().nullable(),
  sourceUrl: sourceLink,
  attribution: label,
  license: label.nullable(),
  match: z.enum(['high-confidence', 'possible']),
  confirmationRequired: z.boolean(),
  format: z.enum(['mp3', 'wav']),
})
const job = z.object({
  id,
  title: label,
  artist: label,
  artwork: asset.nullable(),
  bytes: z.int().nonnegative().nullable(),
  format: label.nullable(),
  status: z
    .string()
    .transform((value) => value.toUpperCase())
    .pipe(
      z.enum([
        'QUEUED',
        'FETCHING',
        'PROCESSING',
        'VALIDATING',
        'UPLOADING',
        'READY',
        'EXPIRED',
        'FAILED',
        'CANCELLED',
      ]),
    ),
  progress: z.int().min(0).max(100),
  canRetry: z.boolean(),
  canCancel: z.boolean(),
  file: asset.nullable(),
})
export type Source = z.infer<typeof source>
export type Job = z.infer<typeof job>
const spotifyId = '[A-Za-z0-9]{22}'
const spotifyTrackUrl = new RegExp(
  '^https://open\\.spotify\\.com(?::443)?/track/' +
    spotifyId +
    '/?(?:\\?[^#]*)?(?:#.*)?$',
  'i',
)
const spotify = z
  .object({
    provider: z.literal('spotify'),
    id: z.string().regex(new RegExp('^' + spotifyId + '$')),
    title: label,
    artist: z.string().min(1).max(25050),
    album: label,
    explicit: z.boolean().optional(),
    durationMs: z.int().nonnegative(),
    artwork: z
      .string()
      .regex(/^https:\/\/i\.scdn\.co\/image\/[0-9a-f]+$/i)
      .nullable(),
    attribution: z.object({
      name: z.literal('Spotify'),
      url: z
        .string()
        .regex(/^https:\/\/open\.spotify\.com\/track\/[A-Za-z0-9]{22}$/),
    }),
  })
  .refine((value) => value.attribution.url.endsWith('/' + value.id))

export function identify(input: string) {
  const q = input.trim()
  if (!q || /\p{Cc}/u.test(q))
    throw new Error('Enter a song name or a Spotify track link.')
  if (
    /^(?:[a-z][\w+.-]*:\/\/|(?:https?|spotify|javascript|data|file|blob|mailto):|\/\/|www\.|open\.spotify\.com\/)/i.test(
      q,
    )
  ) {
    const url = URL.parse(q)
    if (
      q.length <= 512 &&
      !/[\s\\]/u.test(q) &&
      (new RegExp('^spotify:track:' + spotifyId + '$').test(q) ||
        (url?.protocol === 'https:' &&
          url.hostname === 'open.spotify.com' &&
          !url.username &&
          !url.password &&
          !url.port &&
          url.pathname.startsWith('/track/') &&
          spotifyTrackUrl.test(q)))
    )
      return { type: 'spotify' as const, q }
    throw new Error(
      'Use a canonical Spotify track link or enter the song name.',
    )
  }
  if (q.length > 200) throw new Error('Song names can be up to 200 characters.')
  return { type: 'song' as const, q }
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status = 0,
  ) {
    super(message)
  }
}
const errorEnvelope = z.object({
  error: z.object({
    code: z.string().regex(/^[A-Z_]{1,80}$/),
    message: z.string().min(1).max(500),
  }),
})
export function transient(error: unknown) {
  return (
    error instanceof ApiError &&
    (['NETWORK', 'TIMEOUT'].includes(error.code) ||
      ([502, 503, 504].includes(error.status) &&
        ![
          'SPOTIFY_DISABLED',
          'SPOTIFY_CREDENTIALS_MISSING',
          'SPOTIFY_ACCESS_DENIED',
          'DOWNLOADS_DISABLED',
        ].includes(error.code)))
  )
}
export function retryRead(failures: number, error: unknown) {
  return failures < 1 && transient(error)
}
export function pollingInterval(
  data: Job | Job[] | undefined,
  error: Error | null,
  failures: number,
) {
  const jobs = Array.isArray(data) ? data : data ? [data] : []
  if (error)
    return transient(error)
      ? Math.min(15000, 2000 * 2 ** Math.min(failures, 3))
      : false
  if (jobs.some(active)) return 2000
  return jobs.some((job) => job.status === 'READY') ? 15000 : false
}

async function call<T>(
  path: string,
  schema: z.ZodType<T>,
  init: RequestInit = {},
): Promise<T> {
  const { signal: caller, ...options } = init
  const deadline = AbortSignal.timeout(10000)
  const signal = caller ? AbortSignal.any([caller, deadline]) : deadline
  const headers = new Headers(options.headers)
  headers.set('Accept', 'application/json')
  if (options.body) headers.set('Content-Type', 'application/json')
  try {
    const response = await fetch('/api/v1' + path, {
      ...options,
      signal,
      headers,
      credentials: 'same-origin',
      redirect: 'error',
    })
    const body: unknown = response.headers
      .get('content-type')
      ?.includes('application/json')
      ? await response.json().catch((error: unknown) => {
          signal.throwIfAborted()
          if (error instanceof SyntaxError) return null
          throw error
        })
      : null
    if (!response.ok) {
      const parsed = errorEnvelope.safeParse(body)
      if (parsed.success)
        throw new ApiError(
          parsed.data.error.message,
          parsed.data.error.code,
          response.status,
        )
      throw new ApiError(
        'The service is currently unavailable. Try again later.',
        'HTTP_ERROR',
        response.status,
      )
    }
    const parsed = z.object({ data: schema }).safeParse(body)
    if (!parsed.success)
      throw new ApiError(
        'The service returned an unreadable response.',
        'INVALID_RESPONSE',
        response.status,
      )
    return parsed.data.data
  } catch (error) {
    caller?.throwIfAborted()
    if (deadline.aborted)
      throw new ApiError('The request timed out. Try again.', 'TIMEOUT')
    if (error instanceof ApiError) throw error
    throw new ApiError(
      'Could not connect. Check your connection and retry.',
      'NETWORK',
    )
  }
}

const csrf = { 'X-SoundFetch-CSRF': '1' }
let sessionRequest: Promise<unknown> | undefined
function downloadSession() {
  const establish = () =>
    call('/sessions', z.object({ expiresAt: z.iso.datetime() }), {
      method: 'POST',
      headers: csrf,
    })
  sessionRequest ??= (
    navigator.locks
      ? navigator.locks.request('soundfetch-session', establish)
      : establish()
  ).finally(() => {
    sessionRequest = undefined
  })
  return sessionRequest
}
const historyPage = z.object({
  items: z.array(job).max(50),
  nextCursor: z
    .string()
    .regex(/^\d{13}_[0-9a-f-]{36}$/)
    .nullable(),
})
const signedUrl = z.url().refine((value) => {
  const url = new URL(value)
  return (
    !url.username &&
    !url.password &&
    (url.protocol === 'https:' ||
      (url.protocol === 'http:' &&
        ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))
  )
})
export const api = {
  search(
    input: string,
    cursor: string | null,
    signal: AbortSignal,
    artist = '',
  ) {
    const params = new URLSearchParams(
      artist ? { ...(input ? { title: input } : {}), artist } : { q: input },
    )
    if (cursor) params.set('cursor', cursor)
    return call('/search?' + params, searchPage, { signal })
  },
  resolveSpotify(url: string, signal: AbortSignal) {
    return call('/tracks/resolve', spotify, {
      method: 'POST',
      body: JSON.stringify({ url }),
      signal,
    })
  },
  suggestions(input: string, signal: AbortSignal) {
    return call(
      '/search/suggestions?' + new URLSearchParams({ q: input }),
      searchPage,
      { signal },
    )
  },
  sources(trackId: string, signal: AbortSignal) {
    return call(
      '/tracks/' + id.parse(trackId) + '/sources',
      z.object({
        items: z.array(source),
        partial: z.boolean(),
        jobsAvailable: z.boolean(),
      }),
      { signal },
    )
  },
  directDownload(trackId: string, sourceId: string, confirmed: boolean) {
    return call(
      '/tracks/' +
        id.parse(trackId) +
        '/sources/' +
        id.parse(sourceId) +
        '/download' +
        (confirmed ? '?confirm=1' : ''),
      z.object({
        url: z.string().refine((value) => {
          const url = URL.parse(value)
          return (
            url?.origin === 'https://prod-1.storage.jamendo.com' &&
            !url.username &&
            !url.password
          )
        }),
      }),
    )
  },
  async create(
    trackId: string,
    sourceId: string,
    quality: number,
    key: string,
    confirmed: boolean,
  ) {
    await downloadSession()
    return call('/downloads', job, {
      method: 'POST',
      headers: { ...csrf, 'Idempotency-Key': key },
      body: JSON.stringify({
        trackId,
        sourceId,
        quality,
        format: 'mp3',
        confirmed,
      }),
    })
  },
  async job(jobId: string, signal: AbortSignal) {
    return call('/downloads/' + id.parse(jobId), job, {
      signal,
    })
  },
  async history(cursor: string | null, signal: AbortSignal) {
    try {
      return await call(
        '/history' + (cursor ? '?' + new URLSearchParams({ cursor }) : ''),
        historyPage,
        { signal },
      )
    } catch (error) {
      if (error instanceof ApiError && error.code === 'SESSION_REQUIRED')
        return { items: [], nextCursor: null }
      throw error
    }
  },
  cancel(jobId: string) {
    return call('/downloads/' + id.parse(jobId) + '/cancel', job, {
      method: 'POST',
      headers: csrf,
    })
  },
  clear(jobId?: string) {
    return call('/history' + (jobId ? '/' + id.parse(jobId) : ''), z.null(), {
      method: 'DELETE',
      headers: csrf,
    })
  },
  file(jobId: string) {
    return call(
      '/downloads/' + id.parse(jobId) + '/file',
      z.object({ url: signedUrl, expiresIn: z.int().positive().max(30) }),
    )
  },
}

export function deliverFile({ url }: { url: string }) {
  const link = document.createElement('a')
  link.href = url
  link.referrerPolicy = 'no-referrer'
  link.click()
}

export const active = (job: Job) =>
  ['QUEUED', 'FETCHING', 'VALIDATING', 'PROCESSING', 'UPLOADING'].includes(
    job.status,
  )

import { useEffect, useRef, useState } from 'react'
import {
  useInfiniteQuery,
  useQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'
import {
  Button,
  Input,
  SearchInput,
  IconButton,
  Drawer,
  EmptyState,
  ErrorState,
  Skeleton,
  StatusIndicator,
} from '@soundfetch/ui'
import { ArrowUpRight, Clipboard, Disc3, X } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import spotifyLogo from './spotify-logo.svg'
import { SaveFile } from './SaveFile'
import {
  api,
  identify,
  active,
  pollingInterval,
  deliverFile,
  ApiError,
  type Track,
  type Source,
} from './api'
export function Artwork({
  src,
  large = false,
}: {
  src: string | null
  large?: boolean
}) {
  return (
    <div aria-hidden className={'artwork ' + (large ? 'large' : '')}>
      <Disc3 />
      {src && (
        <img
          src={src}
          alt=""
          onError={(e) => {
            e.currentTarget.hidden = true
          }}
        />
      )}
    </div>
  )
}
export function Problem({ error, retry }: { error: Error; retry: () => void }) {
  const unavailable =
    error instanceof ApiError &&
    [
      'SPOTIFY_DISABLED',
      'SPOTIFY_CREDENTIALS_MISSING',
      'SPOTIFY_ACCESS_DENIED',
    ].includes(error.code)
  return (
    <ErrorState
      title={
        error instanceof ApiError && error.status === 404
          ? 'Not found'
          : 'Service unavailable'
      }
      description={error.message}
      action={
        !unavailable && (
          <Button variant="secondary" onClick={retry}>
            Retry
          </Button>
        )
      }
    />
  )
}
export function Loading() {
  return (
    <div
      aria-label="Loading recordings"
      aria-busy="true"
      className="loading-rows"
    >
      {[0, 1, 2].map((n) => (
        <Skeleton key={n} height="4rem" />
      ))}
    </div>
  )
}
export function SearchBox({
  initial = '',
  initialArtist = '',
  onSearch,
}: {
  initial?: string
  initialArtist?: string
  onSearch: (params: URLSearchParams) => void
}) {
  const [value, setValue] = useState(initial),
    [message, setMessage] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const [artist, setArtist] = useState(initialArtist)
  const [debounced, setDebounced] = useState('')
  const [editing, setEditing] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value.trim()), 400)
    return () => clearTimeout(timer)
  }, [value])
  const suggest =
    editing &&
    !artist &&
    value.trim() === debounced &&
    debounced.length >= 3 &&
    debounced.length <= 200 &&
    !/[:/]/.test(debounced)
  const suggestions = useQuery({
    queryKey: ['suggestions', suggest ? debounced : ''],
    enabled: suggest,
    queryFn: ({ signal }) => api.suggestions(debounced, signal),
  })
  const reduced = useReducedMotion()
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (
        (e.key === 'k' && (e.ctrlKey || e.metaKey)) ||
        (e.key === '/' &&
          !(
            e.target instanceof HTMLInputElement ||
            e.target instanceof HTMLTextAreaElement
          ))
      ) {
        e.preventDefault()
        field.current?.focus()
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])
  function search(input: string) {
    try {
      const params = new URLSearchParams()
      const term = input.trim()
      const performer = artist.trim()
      if (!performer || term) {
        const identified = identify(term)
        if (performer && identified.type === 'spotify')
          throw new Error('Remove the artist filter when using a Spotify link.')
        params.set('q', term)
      }
      if (performer) params.set('artist', performer)
      setEditing(false)
      setMessage('')
      onSearch(params)
    } catch (e) {
      setMessage((e as Error).message)
    }
  }
  async function paste() {
    try {
      const text = await navigator.clipboard.readText()
      if (text.length <= 512) {
        setValue(text)
        setEditing(true)
      }
      setMessage(
        text.length > 512
          ? 'Clipboard text exceeds the 512-character limit.'
          : '',
      )
    } catch {
      setMessage(
        'Clipboard access is unavailable. Paste directly into the search field.',
      )
    }
    field.current?.focus()
  }
  return (
    <section className="search-section">
      <h2>Search the catalog</h2>
      <motion.form
        role="search"
        className="query-bar"
        animate={{ opacity: 1 }}
        initial={reduced ? false : { opacity: 0.7 }}
        onSubmit={(e) => {
          e.preventDefault()
          search(value)
        }}
      >
        <SearchInput
          ref={field}
          label="Song name or Spotify track link"
          hideLabel
          maxLength={512}
          value={value}
          placeholder="Song name or Spotify track link"
          onChange={(e) => {
            setEditing(true)
            setValue(e.target.value)
            setMessage('')
          }}
        />
        {value && (
          <IconButton
            label="Clear search"
            onClick={() => {
              setValue('')
              setMessage('')
              field.current?.focus()
            }}
          >
            <X size={17} />
          </IconButton>
        )}
        <IconButton label="Paste from clipboard" onClick={() => void paste()}>
          <Clipboard size={17} />
        </IconButton>
        <Button type="submit">
          Search <ArrowUpRight size={16} />
        </Button>
        <Input
          className="artist-filter"
          label="Artist filter"
          hideLabel
          placeholder="Artist filter (optional)"
          value={artist}
          maxLength={200}
          onChange={(event) => setArtist(event.target.value)}
        />
      </motion.form>
      {suggest && suggestions.data?.items.length ? (
        <ul aria-label="Search suggestions" className="suggestions">
          {suggestions.data.items.map((item) => (
            <li key={item.id}>
              <button type="button" onClick={() => search(item.title)}>
                {item.title} · {item.artist}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {message && <p role="alert">{message}</p>}
      <div className="suggestions">
        <span>Title, artist or Spotify track link</span>
        <kbd>Ctrl / ⌘ K</kbd>
      </div>
    </section>
  )
}
let currentPreview: HTMLAudioElement | null = null

function Preview({ path, name }: { path: string; name: string }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [attempt, setAttempt] = useState(0)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const node = audio.current!
    node.src = path
    return () => {
      if (currentPreview === node) currentPreview = null
      node.pause()
      node.removeAttribute('src')
      node.load()
    }
  }, [path, attempt])
  return (
    <>
      <audio
        key={attempt}
        ref={audio}
        controls
        preload="none"
        aria-label={'Preview from ' + name}
        onPlay={(event) => {
          if (currentPreview !== event.currentTarget) currentPreview?.pause()
          currentPreview = event.currentTarget
        }}
        onError={() => setFailed(true)}
      />
      {failed && (
        <p role="alert">
          Preview could not play. The audio may be unavailable or unsupported.{' '}
          <Button
            variant="quiet"
            onClick={() => {
              setFailed(false)
              setAttempt(attempt + 1)
            }}
          >
            Retry preview
          </Button>
        </p>
      )}
    </>
  )
}

function SourceActions({
  track,
  source,
  jobsAvailable,
}: {
  track: Track
  source: Source
  jobsAvailable: boolean
}) {
  const [quality, setQuality] = useState<number | undefined>(
    source.qualities[0],
  )
  const [confirmed, setConfirmed] = useState(false)
  const requestKey = useRef<{ quality: number; key: string } | null>(null)
  const requesting = useRef(false)
  const isOwned = source.id.startsWith('owned_')
  const playable = source.preview
  const cache = useQueryClient()
  const create = useMutation({
    mutationFn: () => {
      const selected = quality ?? 128
      if (requestKey.current?.quality !== selected)
        requestKey.current = { quality: selected, key: crypto.randomUUID() }
      return api.create(
        track.id,
        source.id,
        selected,
        requestKey.current.key,
        confirmed,
      )
    },
    onSuccess: (job) => {
      cache.setQueryData(['job', job.id], job)
      void cache.invalidateQueries({ queryKey: ['history'] })
    },
    onSettled: () => {
      requesting.current = false
    },
  })
  const direct = useMutation({
    mutationFn: () => api.directDownload(track.id, source.id, confirmed),
    onSuccess: deliverFile,
  })
  const jobId = create.data?.id
  const job = useQuery({
    queryKey: ['job', jobId],
    enabled: !!jobId,
    queryFn: ({ signal }) => api.job(jobId!, signal),
    refetchInterval: ({ state }) =>
      pollingInterval(state.data, state.error, state.errorUpdateCount),
  })
  const terminal =
    job.data && ['FAILED', 'EXPIRED', 'CANCELLED'].includes(job.data.status)
  const blocked = !!source.confirmationRequired && !confirmed
  const canDownload =
    source.downloadAllowed &&
    (isOwned
      ? !!source.canProcess && jobsAvailable
      : source.id.startsWith('jamendo_'))
  const locked = create.isPending || (!!create.data && !terminal)
  return (
    <div className="source">
      <h3>{source.name}</h3>
      <p>
        {source.title} · {source.artist} · {source.album ?? 'Album unavailable'}{' '}
        · {source.version ?? 'Version unspecified'} ·{' '}
        {duration(source.durationMs)}
      </p>
      {!source.sourceUrl.startsWith('/') && (
        <a href={source.sourceUrl} rel="noreferrer">
          View source
        </a>
      )}
      <p>
        {source.attribution} {source.license && '· ' + source.license}
      </p>
      <p>
        {source.match === 'high-confidence'
          ? 'High-confidence match'
          : 'Possible match'}
      </p>
      {playable ? (
        <Preview path={playable} name={source.name} />
      ) : (
        <p>Preview unavailable for this source.</p>
      )}
      {canDownload ? (
        <>
          {source.confirmationRequired && (
            <label>
              <input
                type="checkbox"
                checked={confirmed}
                disabled={locked || direct.isPending}
                onChange={(event) => setConfirmed(event.target.checked)}
              />{' '}
              This is the recording I want
            </label>
          )}
          {isOwned && source.qualities.length > 0 && (
            <label>
              MP3 quality{' '}
              <select
                value={quality}
                disabled={locked}
                onChange={(event) => setQuality(Number(event.target.value))}
              >
                {source.qualities.map((bitrate) => (
                  <option key={bitrate} value={bitrate}>
                    {bitrate} kbps
                  </option>
                ))}
              </select>
            </label>
          )}
          {isOwned ? (
            <Button
              loading={create.isPending}
              disabled={blocked || locked}
              onClick={() => {
                if (requesting.current) return
                requesting.current = true
                if (terminal) requestKey.current = null
                create.mutate()
              }}
            >
              {create.error || terminal ? 'Request MP3 again' : 'Request MP3'}
            </Button>
          ) : (
            <Button
              disabled={blocked}
              loading={direct.isPending}
              onClick={() => direct.mutate()}
            >
              Download original {source.format.toUpperCase()}
            </Button>
          )}
        </>
      ) : (
        <p>
          {source.downloadAllowed && source.canProcess && isOwned
            ? 'The download service is disabled in this deployment.'
            : 'This source does not currently allow MP3 delivery.'}
        </p>
      )}
      {(create.error ?? direct.error) && (
        <p role="alert">{(create.error ?? direct.error)?.message}</p>
      )}
      {job.error && (
        <Problem error={job.error} retry={() => void job.refetch()} />
      )}
      {job.data && (
        <>
          <div role="status">
            <StatusIndicator>{job.data.status}</StatusIndicator>{' '}
            {active(job.data) && (
              <progress
                aria-label="Download processing progress"
                value={job.data.progress}
                max={100}
              />
            )}
          </div>
          <a href="/downloads">View downloads</a>
          {job.data.status === 'READY' && (
            <SaveFile job={job.data} label="Save MP3" />
          )}
        </>
      )}
    </div>
  )
}

function Details({ track }: { track: Track }) {
  const q = useQuery({
    queryKey: ['sources', track.id],
    queryFn: ({ signal }) => api.sources(track.id, signal),
  })
  const reduced = useReducedMotion()
  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 5 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18 }}
    >
      <Artwork large src={track.artwork} />
      {!track.sourceUrl.startsWith('/') && (
        <p>
          <a href={track.sourceUrl} rel="noreferrer">
            View recording on {track.attribution}
          </a>
        </p>
      )}
      {track.featuredArtists.length > 0 && (
        <p>Featuring {track.featuredArtists.join(', ')}</p>
      )}
      {track.releaseDate && <p>Released {track.releaseDate}</p>}
      <p>
        {track.album ?? 'Album unavailable'} · {duration(track.durationMs)}
      </p>
      <p>
        {track.version ?? 'Version unspecified'} · {track.attribution}
      </p>
      <h3>Authorized sources</h3>
      {q.data?.partial && (
        <p role="status">Some audio catalogs are temporarily unavailable.</p>
      )}
      {q.isPending ? (
        <Loading />
      ) : q.error ? (
        <Problem error={q.error} retry={() => void q.refetch()} />
      ) : q.data.items.length ? (
        q.data.items.map((s) => (
          <SourceActions
            key={s.id}
            source={s}
            track={track}
            jobsAvailable={q.data.jobsAvailable}
          />
        ))
      ) : (
        <p>No authorized sources available.</p>
      )}
    </motion.div>
  )
}
function duration(ms: number | null) {
  if (ms === null) return 'Unknown duration'
  const seconds = Math.floor(ms / 1000)
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}
function SpotifyResult({ url }: { url: string }) {
  const q = useQuery({
    queryKey: ['spotify-identification', url],
    queryFn: ({ signal }) => api.resolveSpotify(url, signal),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  return (
    <section>
      <h2>Spotify track identification</h2>
      {q.isPaused ? (
        <p role="status">Connect to identify this recording.</p>
      ) : q.isPending ? (
        <Loading />
      ) : q.error ? (
        <Problem error={q.error} retry={() => void q.refetch()} />
      ) : (
        <article className="spotify-recording">
          {q.data.artwork && (
            <img
              className="spotify-cover"
              width="160"
              height="160"
              src={q.data.artwork}
              alt=""
            />
          )}
          <div>
            <a
              className="spotify-attribution"
              href={q.data.attribution.url}
              rel="noreferrer"
              aria-label="Open track on Spotify"
            >
              <img src={spotifyLogo} alt="Spotify" width="92" height="25" />
            </a>
            <h3>
              {q.data.title}{' '}
              {q.data.explicit && (
                <small aria-label="Explicit content">[E]</small>
              )}
            </h3>
            <p>
              {q.data.artist} · {q.data.album} · {duration(q.data.durationMs)}
            </p>
            <p>Spotify identification provides metadata only.</p>
          </div>
        </article>
      )}
      <p>
        <a href="/search">Start a separate catalog search</a> by entering a
        title or artist yourself.
      </p>
    </section>
  )
}
export function SearchResults({
  input,
  artist,
}: {
  input: string
  artist: string
}) {
  try {
    const search = input.trim() ? identify(input) : null
    if (artist.trim().length > 200 || /\p{Cc}/u.test(artist))
      throw new Error('Enter an artist name of up to 200 characters.')
    if (search?.type === 'spotify') {
      if (artist.trim())
        throw new Error('Remove the artist filter when using a Spotify link.')
      return <SpotifyResult url={search.q} />
    }
    if (!search && !artist.trim())
      throw new Error('Enter a song name or artist.')
    return <Results input={search?.q ?? ''} artist={artist.trim()} />
  } catch (error) {
    return <p role="alert">{(error as Error).message}</p>
  }
}
function Results({ input, artist = '' }: { input: string; artist?: string }) {
  const q = useInfiniteQuery({
    queryKey: ['search', input, artist],
    initialPageParam: null as string | null,
    queryFn: ({ signal, pageParam }) =>
      api.search(input, pageParam, signal, artist),
    getNextPageParam: (page) => page.nextCursor,
  })
  const tracks = [
    ...new Map(
      q.data?.pages.flatMap((p) => p.items).map((track) => [track.id, track]),
    ).values(),
  ]
  return (
    <section>
      <h2>Results for “{[input, artist].filter(Boolean).join(' · ')}”</h2>
      {q.data?.pages.some((page) => page.partial) && (
        <p role="status">
          Some catalogs are unavailable. Showing available results.{' '}
          <Button variant="quiet" onClick={() => void q.refetch()}>
            Retry catalogs
          </Button>
        </p>
      )}
      {q.isPaused && <p role="status">Connect to fetch catalog results.</p>}
      {q.isPending ? (
        !q.isPaused && <Loading />
      ) : (
        <>
          {tracks.map((t) => (
            <Drawer
              key={t.id}
              title={t.title}
              description={t.artist}
              trigger={
                <button className="track-row">
                  <Artwork src={t.artwork} />
                  <span>
                    <strong>{t.title}</strong>
                    {t.artist} · {t.album ?? 'Album unavailable'}
                    <small>
                      {t.version ?? 'Version unspecified'} · {t.attribution}
                    </small>
                  </span>
                  <time>{duration(t.durationMs)}</time>
                  <ArrowUpRight size={17} />
                </button>
              }
            >
              <Details track={t} />
            </Drawer>
          ))}
          {q.error ? (
            <Problem
              error={q.error}
              retry={() =>
                void (q.isFetchNextPageError ? q.fetchNextPage() : q.refetch())
              }
            />
          ) : !tracks.length ? (
            <EmptyState
              title="No recordings found"
              description="Try another title, artist or recording version."
            />
          ) : null}
          {q.hasNextPage && !q.error && (
            <Button
              loading={q.isFetchingNextPage}
              onClick={() => void q.fetchNextPage()}
            >
              Load more
            </Button>
          )}
        </>
      )}
    </section>
  )
}

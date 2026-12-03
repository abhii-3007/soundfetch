import { useEffect, useRef, useState } from 'react'
import {
  useInfiniteQuery,
  useQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'
import {
  Button,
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
import { api, identify, active, type Track, type Source } from './api'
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
  return (
    <ErrorState
      title="Service unavailable"
      description={error.message}
      action={
        <Button variant="secondary" onClick={retry}>
          Retry
        </Button>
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
export function SearchBox({ initial = '' }: { initial?: string }) {
  const [value, setValue] = useState(initial),
    [message, setMessage] = useState('')
  const field = useRef<HTMLInputElement>(null)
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
      identify(input)
      location.assign('/search?' + new URLSearchParams({ q: input.trim() }))
    } catch (e) {
      setMessage((e as Error).message)
    }
  }
  async function paste() {
    try {
      const text = await navigator.clipboard.readText()
      if (text.length <= 200) setValue(text)
      setMessage(
        text.length > 200
          ? 'Clipboard text exceeds the 200-character limit.'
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
          maxLength={200}
          value={value}
          placeholder="Song name or Spotify track link"
          onChange={(e) => {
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
      </motion.form>
      {message && <p role="alert">{message}</p>}
      <div className="suggestions">
        <span>Try a search</span>
        {['Acoustic sessions', 'Live recordings', 'Piano solos'].map((q) => (
          <button key={q} onClick={() => search(q)}>
            {q}
          </button>
        ))}
        <kbd>Ctrl / ⌘ K</kbd>
      </div>
    </section>
  )
}
function SourceActions({ track, source }: { track: Track; source: Source }) {
  const [quality, setQuality] = useState(source.qualities[0]),
    [previewError, setPreviewError] = useState(false)
  const cache = useQueryClient()
  const create = useMutation({
    mutationFn: () => api.create(track.id, source.id, quality!),
    onSuccess: (job) => {
      cache.setQueryData(['job', job.id], job)
      void cache.invalidateQueries({ queryKey: ['history'] })
    },
  })
  const job = useQuery({
    queryKey: ['job', create.data?.id],
    enabled: !!create.data,
    queryFn: ({ signal }) => api.job(create.data!.id, signal),
    refetchInterval: (q) =>
      q.state.data && active(q.state.data) ? 2000 : false,
  })
  return (
    <div className="source">
      <h3>{source.name}</h3>
      {source.preview && (
        <>
          <audio
            controls
            preload="none"
            aria-label={'Preview from ' + source.name}
            src={source.preview}
            onError={() => setPreviewError(true)}
          />
          {previewError && <p role="alert">Preview unavailable.</p>}
        </>
      )}
      {source.downloadAllowed && quality !== undefined ? (
        <>
          <label>
            MP3 quality{' '}
            <select
              value={quality}
              onChange={(e) => setQuality(Number(e.target.value))}
            >
              {source.qualities.map((q) => (
                <option key={q} value={q}>
                  {q} kbps
                </option>
              ))}
            </select>
          </label>
          <Button
            loading={create.isPending}
            disabled={!!create.data}
            onClick={() => create.mutate()}
          >
            Request MP3
          </Button>
        </>
      ) : (
        <p>Download unavailable</p>
      )}
      {create.error && <p role="alert">{create.error.message}</p>}
      {job.error && (
        <Problem error={job.error} retry={() => void job.refetch()} />
      )}
      {job.data && (
        <div role="status">
          <StatusIndicator>{job.data.status}</StatusIndicator> ·{' '}
          <a href="/downloads">View downloads</a>
          {job.data.status === 'COMPLETED' && job.data.file && (
            <a download href={job.data.file}>
              Save MP3
            </a>
          )}
        </div>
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
      <p>
        {track.album ?? 'Album unavailable'} · {duration(track.durationMs)}
      </p>
      <p>
        {track.version ?? 'Version unspecified'} · {track.attribution}
      </p>
      <h3>Authorized sources</h3>
      {q.isPending ? (
        <Loading />
      ) : q.error ? (
        <Problem error={q.error} retry={() => void q.refetch()} />
      ) : q.data.length ? (
        q.data.map((s) => <SourceActions key={s.id} source={s} track={track} />)
      ) : (
        <p>No authorized sources available.</p>
      )}
    </motion.div>
  )
}
function duration(ms: number) {
  const seconds = Math.floor(ms / 1000)
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}
export function Results({ input }: { input: string }) {
  const q = useInfiniteQuery({
    queryKey: ['search', input],
    initialPageParam: null as string | null,
    queryFn: ({ signal, pageParam }) => api.search(input, pageParam, signal),
    getNextPageParam: (page) => page.nextCursor,
  })
  const tracks = q.data?.pages.flatMap((p) => p.items) ?? []
  return (
    <section>
      <h2>Results for “{input}”</h2>
      {q.isPending ? (
        <Loading />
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

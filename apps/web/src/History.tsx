import { useState } from 'react'
import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query'
import { Button, Dialog, EmptyState, StatusIndicator } from '@soundfetch/ui'
import { api, active, pollingInterval, type Job } from './api'
import { Artwork, Problem, Loading } from './Catalog'
import { SaveFile } from './SaveFile'
function Entry({ job }: { job: Job }) {
  const cache = useQueryClient()
  const cancel = useMutation({
    mutationFn: () => api.cancel(job.id),
    onSuccess: async (updated) => {
      cache.setQueryData(['job', job.id], updated)
      await cache.invalidateQueries({ queryKey: ['history'] })
    },
  })
  return (
    <article className="history-row">
      <Artwork src={job.artwork} />
      <div>
        <h3>{job.title}</h3>
        <p>{job.artist}</p>
        <small>
          {[
            job.format,
            job.bytes !== null
              ? new Intl.NumberFormat(undefined, {
                  maximumFractionDigits: 1,
                }).format(job.bytes / 1e6) + ' MB'
              : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </small>
      </div>
      <StatusIndicator
        tone={
          job.status === 'FAILED'
            ? 'error'
            : active(job)
              ? 'pending'
              : 'neutral'
        }
      >
        {job.status.toLowerCase()}
      </StatusIndicator>
      {active(job) && (
        <progress
          aria-label="Download processing progress"
          value={job.progress}
          max={100}
        />
      )}
      {['FAILED', 'EXPIRED', 'CANCELLED'].includes(job.status) && (
        <a
          href={
            '/search?' +
            new URLSearchParams({ q: job.title, artist: job.artist })
          }
        >
          Find the recording again
        </a>
      )}
      {job.canCancel && (
        <Button
          variant="secondary"
          loading={cancel.isPending}
          onClick={() => cancel.mutate()}
        >
          Cancel
        </Button>
      )}
      {job.status === 'READY' && <SaveFile job={job} label="Save file" />}
      <ClearHistory job={job} />
      {cancel.error && <p role="alert">{cancel.error.message}</p>}
    </article>
  )
}
function ClearHistory({ job }: { job?: Job }) {
  const cache = useQueryClient()
  const [open, setOpen] = useState(false)
  const clear = useMutation({
    mutationFn: () => api.clear(job?.id),
    onSuccess: async () => {
      setOpen(false)
      await Promise.all([
        cache.invalidateQueries({ queryKey: ['history'] }),
        cache.invalidateQueries({ queryKey: job ? ['job', job.id] : ['job'] }),
      ])
    },
  })
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button
          variant="secondary"
          aria-label={job ? 'Remove ' + job.title + ' from history' : undefined}
        >
          {job ? 'Remove' : 'Clear history'}
        </Button>
      }
      title={job ? 'Remove this download?' : 'Clear download history?'}
      description="This removes the selected entries, cancels any active jobs and blocks new file links. Files already saved to your device are kept."
    >
      <Button loading={clear.isPending} onClick={() => clear.mutate()}>
        {job ? 'Confirm remove' : 'Confirm clear'}
      </Button>
      {clear.error && <p role="alert">{clear.error.message}</p>}
    </Dialog>
  )
}
export function History() {
  const q = useInfiniteQuery({
    queryKey: ['history'],
    initialPageParam: null as string | null,
    queryFn: ({ signal, pageParam }) => api.history(pageParam, signal),
    getNextPageParam: (page) => page.nextCursor,
    refetchInterval: ({ state }) =>
      pollingInterval(
        state.data?.pages.flatMap((page) => page.items),
        state.error,
        state.errorUpdateCount,
      ),
  })
  const jobs = [
    ...new Map(
      q.data?.pages.flatMap((page) => page.items).map((job) => [job.id, job]),
    ).values(),
  ]
  return (
    <section className="downloads">
      <div className="section-kicker">
        <span />
        Library
      </div>
      <h1>Downloads</h1>
      <p>
        History is available in this browser until your anonymous session
        expires.
      </p>
      {jobs.length > 0 && <ClearHistory />}
      {q.error && (
        <Problem
          error={q.error}
          retry={() =>
            void (q.isFetchNextPageError ? q.fetchNextPage() : q.refetch())
          }
        />
      )}
      {q.isPending ? (
        q.isPaused ? (
          <p role="status">Connect to load download history.</p>
        ) : (
          <Loading />
        )
      ) : jobs.length ? (
        jobs.map((job) => <Entry key={job.id} job={job} />)
      ) : (
        !q.error && (
          <EmptyState
            title="No downloads yet"
            description="Authorized downloads will appear here."
            action={<a href="/">Discover music</a>}
          />
        )
      )}
      {q.hasNextPage && !q.isFetchNextPageError && (
        <Button
          loading={q.isFetchingNextPage}
          disabled={q.isFetching}
          onClick={() => void q.fetchNextPage()}
        >
          Load more
        </Button>
      )}
    </section>
  )
}

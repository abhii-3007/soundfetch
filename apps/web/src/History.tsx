import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Dialog, EmptyState, StatusIndicator } from '@soundfetch/ui'
import { api, active, type Job } from './api'
import { Artwork, Problem, Loading } from './Catalog'
function Entry({ job }: { job: Job }) {
  const cache = useQueryClient()
  const action = useMutation({
    mutationFn: (name: 'retry' | 'cancel') => api.action(job.id, name),
    onSuccess: async () => {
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
      {job.canRetry && (
        <Button
          disabled={action.isPending}
          onClick={() => action.mutate('retry')}
        >
          Retry
        </Button>
      )}
      {job.canCancel && (
        <Button
          variant="secondary"
          disabled={action.isPending}
          onClick={() => action.mutate('cancel')}
        >
          Cancel
        </Button>
      )}
      {job.status === 'COMPLETED' && job.file && (
        <a download href={job.file}>
          Save file
        </a>
      )}
      {action.error && <p role="alert">{action.error.message}</p>}
    </article>
  )
}
export function History() {
  const q = useQuery({
    queryKey: ['history'],
    queryFn: ({ signal }) => api.history(signal),
    refetchInterval: (q) => (q.state.data?.some(active) ? 2000 : false),
  })
  const [open, setOpen] = useState(false)
  const clear = useMutation({
    mutationFn: api.clear,
    onSuccess: async () => {
      setOpen(false)
      await q.refetch()
    },
  })
  return (
    <section className="downloads">
      <div className="section-kicker">
        <span />
        Library
      </div>
      <h1>Downloads</h1>
      {q.data?.length ? (
        <Dialog
          open={open}
          onOpenChange={setOpen}
          trigger={<Button variant="secondary">Clear history</Button>}
          title="Clear download history?"
          description="Remove past entries from your history. Files already saved to your device are kept."
        >
          <Button loading={clear.isPending} onClick={() => clear.mutate()}>
            Confirm clear
          </Button>
          {clear.error && <p role="alert">{clear.error.message}</p>}
        </Dialog>
      ) : null}
      {q.isPending ? (
        <Loading />
      ) : q.error ? (
        <Problem error={q.error} retry={() => void q.refetch()} />
      ) : q.data.length ? (
        q.data.map((job) => <Entry key={job.id} job={job} />)
      ) : (
        <EmptyState
          title="No downloads yet"
          description="Authorized downloads will appear here."
          action={<a href="/">Discover music</a>}
        />
      )}
    </section>
  )
}

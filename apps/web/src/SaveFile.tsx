import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '@soundfetch/ui'
import { api, ApiError, deliverFile, type Job } from './api'

export function SaveFile({ job, label }: { job: Job; label: string }) {
  const cache = useQueryClient()
  const save = useMutation({
    mutationFn: () => api.file(job.id),
    onSuccess: deliverFile,
    onError(error) {
      if (error instanceof ApiError && error.code === 'DOWNLOAD_EXPIRED') {
        void cache.invalidateQueries({ queryKey: ['job', job.id] })
        void cache.invalidateQueries({ queryKey: ['history'] })
      }
    },
  })
  const denied =
    save.error instanceof ApiError && save.error.code === 'DOWNLOAD_DENIED'
  return (
    <>
      <Button
        loading={save.isPending}
        disabled={denied}
        onClick={() => save.mutate()}
      >
        {label}
      </Button>
      {save.error && <p role="alert">{save.error.message}</p>}
    </>
  )
}

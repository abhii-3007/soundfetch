import { setTimeout as delay } from 'node:timers/promises'
import type { FetchJson } from './metadata.js'
import { boundedJson, providerFetch, type ProviderFetcher } from './outbound.js'
class HttpFailure extends Error {
  constructor(
    readonly status: number,
    readonly retryAfterMs: number,
  ) {
    super('Provider request failed')
  }
}
export function providerTransport(
  acquire: () => Promise<boolean>,
  fetcher: ProviderFetcher = providerFetch,
  timeoutMs = 2200,
  waitForSlotMs = 1300,
): FetchJson {
  let failures = 0
  let reopenAt = 0
  let probing = false
  return async (url, signal, headers) => {
    signal.throwIfAborted()
    if (Date.now() < reopenAt || probing)
      throw new Error('Provider cooling down')
    const probe = failures >= 3
    if (probe) probing = true
    try {
      for (let attempt = 0; ; attempt++) {
        const until = Date.now() + waitForSlotMs
        while (!(await acquire())) {
          if (Date.now() >= until)
            throw new Error('Provider rate limit reached')
          await delay(140 + Math.random() * 60, undefined, { signal })
        }
        signal.throwIfAborted()
        try {
          const response = await fetcher(url, {
            redirect: 'error',
            headers: new Headers({ Accept: 'application/json', ...headers }),
            signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
          })
          if (response.status === 404) {
            await response.body?.cancel()
            failures = 0
            return null
          }
          if (!response.ok) {
            const retryAfter = response.headers.get('retry-after')
            const wait = retryAfter
              ? /^\d+$/.test(retryAfter)
                ? Number(retryAfter) * 1000
                : Math.max(0, Date.parse(retryAfter) - Date.now())
              : 0
            await response.body?.cancel()
            throw new HttpFailure(
              response.status,
              Number.isFinite(wait) ? wait : 0,
            )
          }
          const body = await boundedJson(response, 1024 * 1024)
          failures = 0
          return body
        } catch (error) {
          signal.throwIfAborted()
          const transient =
            !(error instanceof HttpFailure) ||
            error.status === 429 ||
            error.status >= 500
          const retryAfter =
            error instanceof HttpFailure ? error.retryAfterMs : 0
          if (transient && ++failures >= 3)
            reopenAt = Date.now() + Math.max(30000, retryAfter)
          if (retryAfter > 1000) {
            reopenAt = Date.now() + retryAfter
            throw error
          }
          if (!transient || attempt >= 1 || reopenAt > Date.now()) throw error
          await delay(
            Math.max(retryAfter, 180 + Math.random() * 160),
            undefined,
            { signal },
          )
        }
      }
    } finally {
      if (probe) probing = false
    }
  }
}

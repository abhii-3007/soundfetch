import { EventEmitter } from 'node:events'
import type { LookupFunction } from 'node:net'
import { expect, it, vi } from 'vitest'
import { providerFetch } from '../apps/api/src/providers/outbound.js'

const network = vi.hoisted(() => ({ lookup: vi.fn(), request: vi.fn() }))
vi.mock('node:dns', () => ({ lookup: network.lookup }))
vi.mock('node:https', () => ({ request: network.request }))

it('pins the TLS connection to a validated DNS answer and never follows redirects', async () => {
  const address = { address: '93.184.216.34', family: 4 }
  network.lookup.mockImplementation((_host, _options, callback) =>
    callback(null, [address]),
  )
  const pinned = vi.fn()
  const destroy = vi.fn()
  network.request.mockImplementation(
    (
      url: URL,
      options: {
        rejectUnauthorized: boolean
        agent: boolean
        lookup: LookupFunction
      },
      respond,
    ) => {
      expect(url.hostname).toBe('api.spotify.com')
      expect(options.rejectUnauthorized).toBe(true)
      expect(options.agent).toBe(false)
      const req = new EventEmitter()
      return Object.assign(req, {
        end() {
          options.lookup(url.hostname, { all: true }, (error, records) => {
            pinned(error, records)
            respond({
              statusCode: 302,
              headers: { location: 'https://outside.example/' },
              destroy,
            })
          })
        },
      })
    },
  )
  await expect(
    providerFetch('https://api.spotify.com/v1/tracks/0123456789012345678901'),
  ).rejects.toThrow('Unsupported provider response')
  expect(pinned).toHaveBeenCalledWith(null, [address])
  expect(destroy).toHaveBeenCalledOnce()
  expect(network.request).toHaveBeenCalledOnce()
})

import { lookup } from 'node:dns'
import { request } from 'node:https'
import { BlockList, isIP } from 'node:net'
const maxProviderBytes = 1024 * 1024

const reserved4 = new BlockList()
for (const [address, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.31.196.0', 24],
  ['192.52.193.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['192.175.48.0', 24],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const)
  reserved4.addSubnet(address, prefix)
const global6 = new BlockList()
global6.addSubnet('2000::', 3, 'ipv6')
const reserved6 = new BlockList()
for (const [address, prefix] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3ffe::', 16],
  ['3fff::', 20],
] as const)
  reserved6.addSubnet(address, prefix, 'ipv6')

export function publicAddress(address: string) {
  if (address.includes('%')) return false
  const family = isIP(address)
  if (family === 4) return !reserved4.check(address)
  return (
    family === 6 &&
    global6.check(address, 'ipv6') &&
    !reserved6.check(address, 'ipv6')
  )
}

export function selectAddress(
  addresses: readonly { address: string; family: number }[],
) {
  if (
    !addresses.length ||
    addresses.some(
      ({ address, family }) =>
        isIP(address) !== family || !publicAddress(address),
    )
  )
    throw new Error('Provider DNS returned a disallowed address')
  return addresses.find(({ family }) => family === 4) ?? addresses[0]!
}

export function providerDestination(input: string | URL, method: string) {
  const url = new URL(input)
  const valid =
    (method === 'GET' &&
      ((url.hostname === 'musicbrainz.org' &&
        /^\/ws\/2\/recording(?:\/[0-9a-f-]{36})?$/i.test(url.pathname)) ||
        (url.hostname === 'api.jamendo.com' &&
          url.pathname === '/v3.0/tracks/') ||
        (url.hostname === 'api.spotify.com' &&
          /^\/v1\/tracks\/[A-Za-z0-9]{22}$/.test(url.pathname)))) ||
    (method === 'POST' &&
      url.hostname === 'accounts.spotify.com' &&
      url.pathname === '/api/token' &&
      !url.search)
  if (
    !valid ||
    url.protocol !== 'https:' ||
    url.port ||
    url.username ||
    url.password ||
    url.hash ||
    url.href.length > 4096
  )
    throw new Error('Provider destination is not allowed')
  return url
}

export type ProviderFetcher = (
  url: string | URL,
  init?: RequestInit,
) => Promise<Response>

// The native HTTPS request uses our selected address without replacing the TLS hostname.
// A fresh connection prevents reuse of a socket under a different validation decision.
export const providerFetch: ProviderFetcher = async (input, init = {}) => {
  const method = init.method ?? 'GET'
  const url = providerDestination(input, method)
  const headers = new Headers(init.headers)
  headers.set('Accept-Encoding', 'identity')
  const body =
    init.body instanceof URLSearchParams ? init.body.toString() : init.body
  if (
    body != null &&
    (typeof body !== 'string' || Buffer.byteLength(body) > 8192)
  )
    throw new Error('Invalid provider request body')
  if (typeof body === 'string')
    headers.set('Content-Length', String(Buffer.byteLength(body)))
  const outgoing: Record<string, string> = Object.create(null)
  headers.forEach((value, key) => {
    outgoing[key] = value
  })
  const deadline = AbortSignal.timeout(5000)
  const signal = init.signal
    ? AbortSignal.any([deadline, init.signal])
    : deadline
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method,
        headers: outgoing,
        agent: false,
        maxHeaderSize: 16384,
        rejectUnauthorized: true,
        signal,
        lookup(host, options, callback) {
          lookup(host, { all: true, verbatim: true }, (error, records) => {
            if (error) return callback(error, '', 0)
            try {
              const selected = selectAddress(records)
              if (options.all) callback(null, [selected])
              else callback(null, selected.address, selected.family)
            } catch (failure) {
              callback(failure as NodeJS.ErrnoException, '', 0)
            }
          })
        },
      },
      (res) => {
        const status = res.statusCode ?? 502
        if (
          (status >= 300 && status < 400) ||
          (res.headers['content-encoding'] &&
            res.headers['content-encoding'] !== 'identity')
        ) {
          res.destroy()
          reject(new Error('Unsupported provider response'))
          return
        }
        const responseHeaders = new Headers()
        for (const [key, value] of Object.entries(res.headers))
          if (typeof value === 'string') responseHeaders.set(key, value)
        const options = { status, headers: responseHeaders }
        if (status === 204 || status === 205 || status >= 400) {
          res.destroy()
          resolve(new Response(null, options))
          return
        }
        const chunks: Buffer[] = []
        let bytes = 0
        function tooLarge() {
          res.destroy()
          reject(new Error('Provider response exceeds size limit'))
        }
        if (Number(res.headers['content-length']) > maxProviderBytes) {
          tooLarge()
          return
        }
        res.on('data', (chunk: Buffer) => {
          bytes += chunk.length
          if (bytes > maxProviderBytes) tooLarge()
          else chunks.push(chunk)
        })
        res.once('error', reject)
        res.once('end', () => {
          if (bytes <= maxProviderBytes)
            resolve(
              new Response(
                Uint8Array.from(Buffer.concat(chunks, bytes)),
                options,
              ),
            )
        })
      },
    )
    req.once('error', reject)
    req.end(body ?? undefined)
  })
}

export async function boundedJson(
  response: Response,
  maxBytes: number,
): Promise<unknown> {
  const reader = response.body?.getReader()
  if (!reader) throw new Error('Provider response is empty')
  const chunks: Uint8Array[] = []
  let bytes = 0
  try {
    if (Number(response.headers.get('content-length')) > maxBytes)
      throw new Error('Provider response exceeds size limit')
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > maxBytes)
        throw new Error('Provider response exceeds size limit')
      chunks.push(value)
    }
    return JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(
        Buffer.concat(chunks, bytes),
      ),
    )
  } finally {
    await reader.cancel()
    reader.releaseLock()
  }
}

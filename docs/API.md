# Backend API

The versioned API uses JSON envelopes. Success responses contain `data` and `requestId`. Errors contain `error.code`, a safe `error.message`, and `requestId`. The generated request ID is also returned as `X-Request-ID`. Caller-supplied IDs are ignored.

| Method and path    | Response                                                                                 |
| ------------------ | ---------------------------------------------------------------------------------------- |
| GET /api/v1/health | 200 with status ok, process liveness                                                     |
| GET /api/v1/ready  | 200 with status ready when PostgreSQL and Redis respond, otherwise generic 503 NOT_READY |
| GET /healthz       | Legacy liveness response with status ok                                                  |
| OPTIONS /api/v1/*  | 204 for an allowlisted public route, origin, method and headers                          |

Unknown routes return 404 NOT_FOUND. Disallowed origins or preflights return 403. Invalid JSON returns 400, oversized bodies return 413, unsupported compression returns 415, request deadlines return 504, and unexpected failures return generic 500 responses. Stack traces and dependency details are excluded in every environment.

CORS permits exact configured origins on public routes. Session, download and history endpoints deny cross-origin preflights. Serve the frontend and API under the same HTTPS origin and preserve the external Host header at the reverse proxy. Trust proxy remains false.

## Configuration and operation

Copy apps/api/.env.example to apps/api/.env and set server-only credentials. NODE_ENV accepts development, test or production. DATABASE_URL and REDIS_URL are required. CORS_ORIGINS is a comma-separated list of exact HTTP(S) origins. Production requires HTTPS origins and a dedicated REDIS_NAMESPACE.

Defaults are 16 KiB JSON bodies, a 10 second request deadline and shutdown deadline, and a 2.5 second readiness deadline. PostgreSQL connection and statement timeouts and Redis command/connect timeouts are 2 seconds. The request middleware provides an AbortSignal in response.locals.signal for future services. HTTP deadlines bound responses. Future operations must honor cancellation and use their own bounded I/O.

Run pnpm db:migrate with DATABASE_URL set to apply reviewed migrations, then pnpm --filter @soundfetch/api dev. Builds and type checks generate the Prisma client. Use a separate deployment identity for migrations and a least-privilege runtime database identity. Redis uses separate expiring cache and session creation limit keys. PostgreSQL stores sessions and enforces download quotas within each session. BullMQ must use a separate queue prefix and dedicated connection with its required retry policy.

SIGINT and SIGTERM mark readiness unavailable, drain HTTP requests, disconnect dependencies, and enforce a hard shutdown deadline. JSON logs record event codes, request IDs, method, status and duration. Requests, query strings, bodies, raw exceptions and infrastructure settings are excluded. Redaction provides an additional layer for structured fields.

## Database and integration verification

The schema stores anonymous session token hashes, independent catalog tracks, provider asset identifiers, license evidence references, jobs, delivery history, quotas and revocations. Spotify metadata has no persistence path. Provider adapters remain disabled pending compliance approval. License references must identify controlled evidence records, with retention and access controls implemented before provider enablement.

Composite foreign keys bind licenses to job sources and deliveries to job sessions. Job admission is serialized per session to enforce rolling quotas. Source-wide and license-specific revocations are indexed by effective time and checked during processing and delivery.

Run pnpm test:integration with DATABASE_URL and REDIS_URL targeting isolated test services after pnpm db:migrate. Tests require real dependencies and fail if configuration or services are missing.

Production PostgreSQL and Redis must run in private networks with no published host ports. infra/compose.yaml is for local development only. Enforce network policy and TLS in deployment infrastructure.

## Frontend integration contract

The production web app calls the API on the same origin. Vite development and preview proxy `/api` to port 3000. Production hosting routes `/api` to Express and page paths to the web entry point. Include the frontend origin in the API’s CORS allowlist.

| Interaction                   | API                                                                                                                                                               |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Search and autocomplete       | GET `/search` or `/search/suggestions` with `q`, `title`, or `artist` as applicable. Search pages use an opaque cursor.                                           |
| Spotify identification        | POST `/tracks/resolve` with the user’s link. Independent catalog search starts with blank fields.                                                                 |
| Source selection and playback | GET `/tracks/{id}/sources`. The response includes `jobsAvailable`, processing permissions, bitrates, and a same-origin preview URL when authorized.               |
| Request and save an MP3       | POST `/downloads` with the session cookie, CSRF header and idempotency key. Poll GET `/downloads/{id}`; use GET `/downloads/{id}/file` immediately before saving. |
| Manage history                | GET `/history`, DELETE `/history/{id}`, and DELETE `/history`. Cancel a job separately with POST `/downloads/{id}/cancel`.                                        |
| Rights reporting              | Online submission is unavailable in this deployment.                                                                                                              |

The browser validates responses before rendering them. Automatic retries are limited to transient failures on reads. Active jobs poll every two seconds with bounded backoff on errors and resume on reconnection. The browser requests a fresh signed URL on each save attempt. `TEST_PIPELINE_BROWSER=true` adds a real Chromium workflow to `pnpm test:pipeline` after building the web app and installing Chromium with Playwright.

## Music search endpoints

Use GET `/api/v1/search` with `q` for broad discovery, `title` or `artist` for field searches, or both for a combined search. Terms are limited to 200 characters each. Use `limit` from 2 to 30 and pass the returned opaque `nextCursor` through unchanged. Pagination is bounded to provider offsets up to 500. GET `/api/v1/search/suggestions?q=...` uses the same recording contract and a smaller result set. GET `/api/v1/tracks/:id` looks up a provider-scoped recording ID.

Search responses include `partial` and `unavailableProviders`. If every selected provider fails, the API returns 503 instead of an empty list. Spotify identification uses the separate resolver and is disabled by default. Rate slots in Redis are shared by replicas that use the same namespace. Provider deadlines, retries and circuit breakers are separate from the API request deadline. Refer to the provider compliance register for credentials and use restrictions.

## Spotify track identification

POST `/api/v1/tracks/resolve` accepts JSON with one field, `url`. Use an HTTPS `open.spotify.com/track/{id}` URL or `spotify:track:{id}` URI. Inputs are limited to 512 characters. Links that need a redirect, other resource types and URLs with embedded credentials are rejected.

The response contains Spotify's identifier, title, artist, album, approved-host artwork URL when available, duration in milliseconds, explicit-content status when supplied, and Spotify attribution with a canonical link. Credentials and audio fields stay on the provider side. See the [provider compliance register](PROVIDER_COMPLIANCE.md) for activation and display requirements.

| Status | Handling                                                                                                                                            |
| ------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400    | Invalid input or unsupported Spotify link                                                                                                           |
| 404    | Track unavailable in the configured market                                                                                                          |
| 429    | Provider or application rate limit. Use the Retry-After header.                                                                                     |
| 503    | Integration disabled, missing configuration, denied API access, token rejected after renewal, or provider unavailable. See the response error code. |

## Authorized audio sources

GET `/api/v1/tracks/:id/sources` resolves a provider-issued MusicBrainz, Jamendo, or owned recording ID. The response includes recording metadata, confidence, an official source link, attribution, and current download eligibility. The API omits unrelated recordings. A possible match requires explicit confirmation in the client.

GET `/api/v1/tracks/:id/sources/:sourceId/download` takes provider-scoped IDs only and accepts `confirm=1` for possible matches. It resolves the recording and source again and checks current rights before serving a local original file or referring the browser to the approved Jamendo download destination. A revoked license returns an error. For Jamendo, send `Accept: application/json` to receive the approved destination in `data.url` and render any rights errors in the client. This route serves originals without submitting transcoding jobs. Source discovery can return partial results when another adapter is unavailable.

GET `/api/v1/media/owned_{sourceId}` serves only a separately prepared, no-store preview from the owned catalog. The license must explicitly allow preview playback worldwide. The API rechecks its review, dates, provenance, and revocation before honoring each request, including byte-range requests. Place the approved clip beside the original as `{providerAssetId without extension}.preview.mp3`. Prepare and validate the short MP3 clip before catalog onboarding. The endpoint has a 2 MiB size limit and never serves the original as a fallback.

## Download pipeline

POST `/api/v1/sessions` establishes or reuses an anonymous browser session. It returns only `expiresAt`, with 201 for a new session or 200 for an existing session. The API uses a host-only, HttpOnly, SameSite=Lax cookie. Production uses `__Host-soundfetch_session` with Secure and Path=/. Local HTTP development uses `soundfetch_session`. Session credentials have 256 bits of randomness and only hashes are stored server-side. The web app removes the former tab-stored bearer token on startup. Existing bearer sessions require a new cookie session and are purged after expiration.

`SESSION_TTL_SECONDS` defaults to 86400 with a seven-day maximum. This is an absolute lifetime. Calling POST `/sessions` after `SESSION_ROTATE_SECONDS` (default 3600) rotates the credential for the same history and immediately invalidates the old value. Rotation never extends the original deadline. A concurrent attempt with a rotated credential returns 409. Production downloads require a stable random 32-byte base64url `SESSION_RATE_KEY` shared by replicas. Creation throttling stores only keyed per-address counters in Redis for up to 15 minutes. Apply client rate limiting at the reverse proxy as well because the API uses the direct peer address.

On POST and DELETE, send `X-SoundFetch-CSRF: 1` and a same-origin Origin in the allowlist. The server verifies that Origin's host matches Host and rejects cross-origin Fetch Metadata. Ordinary browsers set Origin themselves. The session cookie accompanies requests automatically. Job lookups, cancellation, history and signed-file grants use the session as the ownership boundary.

| Request                                | Behavior                                                                                                                                                                                 |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST `/api/v1/downloads`               | Accepts `trackId`, `sourceId`, `format: "mp3"`, `quality: 128 or 192`, and optional `confirmed`. Include an `Idempotency-Key` header. Reusing the key with different inputs returns 409. |
| GET `/api/v1/downloads/:jobId`         | Returns the current stage and persisted progress.                                                                                                                                        |
| GET `/api/v1/downloads/:jobId/file`    | Revalidates current rights and returns a URL valid for up to 30 seconds. The API sets no-store and the object has an attachment filename and audio MIME type.                            |
| POST `/api/v1/downloads/:jobId/cancel` | Cancels pending or active work. The worker observes cancellation during processing.                                                                                                      |

Stages are queued, fetching, validating, processing, uploading, ready, failed, cancelled, and expired. WAV originals can be encoded at the two supported bitrates where the license allows conversion. A valid existing MP3 is delivered at its original encoding. A higher encoding bitrate cannot recover quality from the source. Jamendo uses the separate direct-download route and does not submit conversion jobs.

See [worker deployment and verification](DOWNLOAD_WORKER.md) for required settings, infrastructure and operational limits.

## Download history

| Request                      | Behavior                                                                                                                                            |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET `/api/v1/history`        | Lists this session's download jobs and current states. Accepts `limit` (1–50, default 20) and an opaque `cursor`. Returns `items` and `nextCursor`. |
| DELETE `/api/v1/history/:id` | Removes the job entry from this session. Returns 404 for a missing, removed or foreign entry.                                                       |
| DELETE `/api/v1/history`     | Removes all entries for this session. The request is idempotent.                                                                                    |

History is shared across tabs in one browser profile and is unavailable across devices or profiles. Deletion immediately removes entries from view, cancels active jobs and prevents new file grants. The worker removes associated temporary objects. Previously issued file links may work until their expiration, up to 30 seconds, or until the object is deleted. Files already saved to the device are unaffected. Issuing a file grant does not create a delivery activity record.

Hidden job records are retained only through their rolling 24-hour quota window or session expiration, whichever comes first. The worker purges expired sessions and their job and legacy delivery records in bounded batches after safe object cleanup. If the worker is unavailable, access still ends on time and the purge resumes once it returns. Keep production object lifecycle, log and backup retention policies aligned with the posted privacy notice.

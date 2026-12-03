# Backend API

The versioned API uses JSON envelopes. Success responses contain `data` and `requestId`. Errors contain `error.code`, a safe `error.message`, and `requestId`. The generated request ID is also returned as `X-Request-ID`. Caller-supplied IDs are ignored.

| Method and path    | Response                                                                                 |
| ------------------ | ---------------------------------------------------------------------------------------- |
| GET /api/v1/health | 200 with status ok, process liveness                                                     |
| GET /api/v1/ready  | 200 with status ready when PostgreSQL and Redis respond, otherwise generic 503 NOT_READY |
| GET /healthz       | Legacy liveness response with status ok                                                  |
| OPTIONS /api/v1/*  | 204 for an allowlisted origin, method and headers                                        |

Unknown routes return 404 NOT_FOUND. Disallowed origins or preflights return 403. Invalid JSON returns 400, oversized bodies return 413, unsupported compression returns 415, request deadlines return 504, and unexpected failures return generic 500 responses. Stack traces and dependency details are excluded in every environment.

CORS permits exact configured origins, GET and HEAD, and Content-Type and Authorization headers. Credentialed browser cookies are disabled. Requests without Origin support server clients and probes. CORS does not authenticate clients. Trust proxy remains false.

## Configuration and operation

Copy apps/api/.env.example to apps/api/.env and set server-only credentials. NODE_ENV accepts development, test or production. DATABASE_URL and REDIS_URL are required. CORS_ORIGINS is a comma-separated list of exact HTTP(S) origins. Production requires HTTPS origins and a dedicated REDIS_NAMESPACE.

Defaults are 16 KiB JSON bodies, a 10 second request deadline and shutdown deadline, and a 2.5 second readiness deadline. PostgreSQL connection and statement timeouts and Redis command/connect timeouts are 2 seconds. The request middleware provides an AbortSignal in response.locals.signal for future services. HTTP deadlines bound responses. Future operations must honor cancellation and use their own bounded I/O.

Run pnpm db:migrate with DATABASE_URL set to apply reviewed migrations, then pnpm --filter @soundfetch/api dev. Builds and type checks generate the Prisma client. Use a separate deployment identity for migrations and a least-privilege runtime database identity. Redis cache, session and quota keys have separate namespaces and mandatory bounded TTLs on writes. BullMQ must use a separate queue prefix and dedicated connection with its required retry policy.

SIGINT and SIGTERM mark readiness unavailable, drain HTTP requests, disconnect dependencies, and enforce a hard shutdown deadline. JSON logs record event codes, request IDs, method, status and duration. Requests, query strings, bodies, raw exceptions and infrastructure settings are excluded. Redaction provides an additional layer for structured fields.

## Database and integration verification

The schema stores anonymous session token hashes, independent catalog tracks, provider asset identifiers, license evidence references, jobs, delivery history, quotas and revocations. Spotify metadata has no persistence path. Provider adapters remain disabled pending compliance approval. License references must identify controlled evidence records, with retention and access controls implemented before provider enablement.

Composite foreign keys bind licenses to job sources and deliveries to job sessions. Restrict deletion preserves rights and job evidence. Quota counters require transactional conditional updates when admission is implemented. Source-wide and license-specific revocations are indexed by effective time. Future processing and delivery must enforce revocations and permission validity transactionally.

Run pnpm test:integration with DATABASE_URL and REDIS_URL targeting isolated test services after pnpm db:migrate. Tests require real dependencies and fail if configuration or services are missing.

Production PostgreSQL and Redis must run in private networks with no published host ports. infra/compose.yaml is for local development only. Enforce network policy and TLS in deployment infrastructure.

## Frontend integration contract

The web client expects the following same-origin services under `/api/v1`. These routes are pending backend implementation. The Vite development server proxies API calls to loopback port 3000. Production hosting should route `/api` to Express and other page paths to the web entry point.

| Service          | Client request                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Search           | GET `/search` with `type=song` and text, or `type=spotify` and the track ID in `q`. An optional opaque cursor requests the next page. |
| Source selection | GET `/tracks/{id}/sources` for current download permission, allowed MP3 bitrates and any permitted preview.                           |
| Jobs             | POST `/downloads` with track ID, source ID and quality. GET `/downloads/{id}` for progress.                                           |
| History          | GET `/downloads`, POST `/downloads/{id}/retry` or `/downloads/{id}/cancel`, and DELETE `/downloads/history`.                          |
| Rights reports   | POST `/rights-reports` with contact email, recording and evidence text. Return a receipt ID only after acceptance.                    |

The runtime schemas in the web API module define response shapes. The service must authorize every preview, download and job mutation. Media references are opaque same-origin paths under `/api/v1/media/`. A successful clear-history response carries a null data value. Browser tests intercept requests in the test process. Production uses HTTP responses for all catalog and job data.

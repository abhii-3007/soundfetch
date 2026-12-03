# SoundFetch

SoundFetch is a foundation for music discovery, recording selection, and authorized MP3 downloads. This phase provides a React web shell, Express liveness endpoint, worker configuration check, Prisma schema skeleton, local services, and verification tooling.

| Workspace         | Responsibility                                                                 |
| ----------------- | ------------------------------------------------------------------------------ |
| `apps/web`        | React, Vite, and Tailwind browser UI                                           |
| `apps/api`        | Express API, Zod configuration, and Prisma schema for PostgreSQL               |
| `apps/worker`     | Server-only configuration for BullMQ, Redis, FFmpeg, and S3-compatible storage |
| `packages/shared` | Browser-safe contracts                                                         |
| `packages/ui`     | Shared React components                                                        |
| `infra`           | Local PostgreSQL, Redis, and SeaweedFS                                         |
| `tests`           | Vitest, Supertest, and Playwright smoke tests                                  |

## Requirements

- Node.js 24 LTS. The workspace accepts 24.11 or newer on the 24 line. CI uses the version in `.node-version`.
- pnpm 10.34.9. Install with `npm install --global pnpm@10.34.9` or use the pinned version through Corepack.
- Docker Engine or Docker Desktop and Docker Compose v2 or newer for infrastructure. Use a current engine for loopback port isolation.
- Playwright Chromium for the browser smoke test. On Linux CI use `pnpm exec playwright install --with-deps chromium`.
- A patched FFmpeg build with MP3 encoding support for future media processing. This phase does not call FFmpeg.

## Local development

Install dependencies and start the web/API shell.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

The web app runs at `http://127.0.0.1:5173`. The API liveness endpoint is `http://127.0.0.1:3000/healthz`. It reports process liveness only.

For services and configuration checks, copy `infra/.env.example` to `infra/.env`, `apps/api/.env.example` to `apps/api/.env`, and `apps/worker/.env.example` to `apps/worker/.env`. Use the same local PostgreSQL and S3 settings in each applicable file. URL-encode special characters in database passwords used in connection URLs.

```sh
pnpm infra:config
pnpm infra:up
pnpm db:validate
pnpm worker:check
```

Compose publishes only the local PostgreSQL port 5432, Redis port 6379, and S3 port 8333 on `127.0.0.1`. SeaweedFS bootstraps the bucket from `S3_BUCKET`. Use path-style S3 requests with this local endpoint. The Redis listener has no password and is for single-machine development. `pnpm infra:down` stops the containers and retains named volumes. Changing the initial PostgreSQL password in the Compose environment does not rotate passwords in an existing database volume.

If a port is in use, set `POSTGRES_HOST_PORT`, `REDIS_HOST_PORT`, or `S3_HOST_PORT` in `infra/.env` and update the corresponding app connection URL.

The API requires `DATABASE_URL` and `REDIS_URL`. See [API configuration and endpoints](docs/API.md) for all settings. `DATABASE_URL` remains optional for offline Prisma schema validation. The worker check requires `DATABASE_URL`, `REDIS_URL`, `S3_REGION`, and `S3_BUCKET`. `S3_ENDPOINT` is optional for AWS deployments. Supply both AWS credentials for local storage or omit both when using a credential chain. `FFMPEG_PATH` defaults to `ffmpeg`. Vite has no required environment settings. Its `SOUNDFETCH_PUBLIC_` prefix is reserved for deliberately public settings.

## Verification

```sh
pnpm exec playwright install chromium
pnpm check
pnpm db:validate
docker compose --env-file infra/.env.example -f infra/compose.yaml config --quiet
```

`pnpm check` checks formatting, lint, types, Vitest/Supertest tests, production builds, and the Playwright smoke test against the built web app. `pnpm test:e2e` expects a completed web build.

## Design and compliance

Run `pnpm --filter @soundfetch/web dev` and open `/design-system` for the development component showcase. Import React components from `@soundfetch/ui` and its theme from `@soundfetch/ui/styles.css` after Tailwind. Card artwork accepts intrinsic dimensions, and skeletons accept explicit sizes so loading content can reserve its final space.

- [Architecture and external dependencies](docs/ARCHITECTURE.md)
- [Security requirements](docs/SECURITY.md)
- [Threat model](docs/THREAT_MODEL.md)
- [Provider compliance](docs/PROVIDER_COMPLIANCE.md)
- [Roadmap](docs/ROADMAP.md)

Runtime and tooling choices follow the official compatibility documentation for [Node.js LTS](https://nodejs.org/en/about/previous-releases), [pnpm](https://pnpm.io/10.x/installation), [React](https://react.dev/versions), [Vite](https://vite.dev/guide/), [Tailwind](https://tailwindcss.com/docs/installation/using-vite), [Express](https://expressjs.com/en/starter/installing/), [Prisma 7](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7), [BullMQ](https://docs.bullmq.io/guide/redis-tm-compatibility/), [TypeScript](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-9.html), and [typescript-eslint](https://typescript-eslint.io/users/dependency-versions/). Manifest pins and `pnpm-lock.yaml` fix npm versions. The local PostgreSQL and Redis image tags track supported patch releases within their chosen lines.

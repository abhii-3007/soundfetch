# Architecture

## Components and trust boundaries

| Boundary                                      | Responsibility                                                                                                                                                 |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Browser → API                                 | The React client handles display and user selection. The API will authenticate requests and validate search terms, identifiers, and authorization server-side. |
| API → metadata service                        | A permitted Spotify integration may identify tracks by metadata. The server retains provider credentials and enforces the permitted metadata use.              |
| API → independent audio catalog               | Catalog discovery will return candidates with their own provenance and download eligibility. A recording match never grants a download right.                  |
| API → PostgreSQL and Redis                    | PostgreSQL with Prisma will hold durable recording, authorization, and job state. Redis with BullMQ will coordinate background processing.                     |
| Redis → worker                                | The worker will validate versioned jobs and re-read authorization and asset references from durable state before fetching anything.                            |
| Worker → provider, FFmpeg, and object storage | The worker will retrieve approved assets, pass bounded local files into FFmpeg, and write eligible MP3 outputs to private S3-compatible storage.               |
| API → client download                         | The API will re-check access before issuing a short-lived download grant for one artifact.                                                                     |

The web shell and API run independently. The API contains config, routes, controllers, services, repositories, middleware, providers, validators and utilities. Versioned health and readiness routes, bounded requests, structured redacted logging, strict CORS and shutdown handling are implemented. Prisma models and a transactional PostgreSQL migration cover sessions, independent tracks, sources, licenses, jobs, deliveries, quotas and revocations. The worker command validates configuration and exits. See [API operations](API.md) for configuration and endpoint contracts.

## Recording identity

A song title identifies a query. Candidate recordings should show artist, title, release, version, duration, and territory where available. Compare recording identifiers such as ISRC when their use is permitted, then check version and duration. Treat edits, remasters, live versions, and covers as distinct candidates. Ask the user to select when evidence is ambiguous. Store catalog provenance and rights evidence with the selected asset.

## External dependencies

| Dependency                       | Role                                                                                                                      |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| PostgreSQL 17                    | Durable relational data. Model and migration design belongs to the next phase.                                            |
| Redis 7.4                        | BullMQ backend. Local Compose uses AOF and `noeviction`.                                                                  |
| SeaweedFS 4.56                   | S3-compatible development storage. Production storage and retention settings remain deployment decisions.                 |
| FFmpeg                           | Future MP3 encoding in a dedicated worker process. Install a patched build with an MP3 encoder.                           |
| Spotify and independent catalogs | External trust domains. Availability depends on credentials, terms, territory, quotas, and explicit integration approval. |

Infrastructure references are the [PostgreSQL version policy](https://www.postgresql.org/support/versioning/), [Redis version policy](https://redis.io/docs/latest/operate/oss_and_stack/install/version-mgmt/), [SeaweedFS release](https://github.com/seaweedfs/seaweedfs/releases/tag/4.56), [FFmpeg releases](https://ffmpeg.org/download.html), and [AWS SDK documentation](https://docs.aws.amazon.com/sdk-for-javascript/v3/developer-guide/getting-started-nodejs.html).

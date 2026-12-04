# Download worker deployment

Run the API on the host or as an independent service. Set the database, Redis, owned catalog and private S3 configuration in its server environment. The API enables job routes when `S3_BUCKET` is configured. The worker must use the same database, Redis namespace and bucket. Its catalog directory must contain the same immutable originals mounted read-only. Give the production API read-only signing authority and the worker upload and delete authority for the temporary prefix. Keep the bucket private and serve both storage endpoints over HTTPS in production. Set `S3_PUBLIC_ENDPOINT` when the browser requires a different endpoint from the API's internal S3 connection. [Example S3 roles](../infra/s3-iam.example.json)

Apply the committed Prisma migrations before starting the worker. Use `infra/compose.yaml` with `infra/compose.audio.yaml` for the worker image. Set `OWNED_AUDIO_ROOT` and `AUDIO_WORKER_DATABASE_URL` in the Compose environment. Use host `postgres` in the worker database URL. The base Compose infrastructure remains reachable from the host on loopback. The worker joins only an internal network. The image runs as UID 1000, drops capabilities, uses a read-only root filesystem and a 256 MiB tmpfs, and limits memory, CPUs and PIDs. The Linux host must support Landlock ABI 3 or later and seccomp. The media launcher fails closed if isolation cannot be established.

```sh
pnpm db:migrate
docker compose --env-file infra/.env -f infra/compose.yaml -f infra/compose.audio.yaml up -d --build
```

Only the owned adapter can supply a local source file to the worker. The queue accepts a database job ID and no URLs. Jamendo direct delivery uses its separately validated official destination. There is no server-side remote audio fetcher, redirect follower, DNS lookup, or address-based connection in the pipeline. Any future provider that permits server-side copying needs a separate, tested HTTPS transport with exact hostname checks, public IPv4 and IPv6 validation, pinned resolution, verified TLS, and an egress policy before admission.

FFmpeg and FFprobe receive fixed argument templates, a stripped environment and an isolated job directory. The launcher blocks sockets and limits the executable's filesystem, CPU, memory and file sizes. Only inspected PCM WAV and MP3 inputs up to 40 MiB and 30 minutes are supported. A conversion attempt has a 120-second deadline. Job records and stage progress live in PostgreSQL. BullMQ retries transient failures up to three attempts, recovers stalled jobs, and records terminal failures in a bounded dead-letter queue.

The image builds FFmpeg 9.1 from a digest pinned after checking the upstream signature. Its enabled media components cover PCM WAV input and MP3 validation and conversion. Network protocols, video components and optional filters are excluded. The runtime contains the Node binary and production packages. CI checks WAV conversion, MP3 pass-through and disabled protocols and filters with `tests/worker-image-smoke.mjs` in a network-disabled container. [FFmpeg release verification](https://ffmpeg.org/download.html#releases)

Ready objects expire after 15 minutes. The worker reconciles jobs, deletes expired and failed output, and removes temporary job directories. Configure a bucket lifecycle expiration on `temporary/` as a backstop for orphaned objects after abrupt shutdown. Already issued S3 links are bearer credentials and remain usable until their short expiry or object deletion. The API issues new links only after checking session and current rights.

Run `pnpm test:pipeline` with PostgreSQL, Redis, the private test bucket and FFmpeg/FFprobe available. The test generates a synthetic WAV, submits it through the authenticated API, verifies that the signed output decodes as MP3, and checks unsigned access, session ownership, cancellation, revocation and expiry.

# Security

The scaffold binds the web and API to loopback by default, publishes development infrastructure on IPv4 loopback, validates server configuration with Zod, and applies Helmet headers to API responses. The deployment that serves the frontend must define its own headers. Use an isolated local Docker project network and development-only placeholder credentials.

## Sensitive information

Database connection strings, Redis credentials, provider client secrets and OAuth tokens, storage access keys, and signing material belong in server configuration or a secret manager. Restrict access by service identity, rotate secrets, and keep values out of application logs, CI logs, frontend environment variables, and compiled assets. Presigned URLs, user-linked searches, rights records, and job history also deserve access and retention controls. Track the minimum evidence needed to account for each delivery.

## Controls required before enabling downloads

1. Authenticate job creation, job status, and artifact delivery. Authorize each resource against the current user and rights state. Use bounded requests, rate limits, and per-user processing quotas.
2. Accept provider-scoped identifiers. Resolve URLs from approved adapters and restrict egress to explicitly approved destinations. Treat redirects and DNS resolution as part of the same validation boundary.
3. Validate queue payloads and resolve exact assets and permissions just in time. Use idempotent job creation and bounded retries. Represent failures explicitly.
4. Use bounded local files in an isolated, non-root FFmpeg process with no network access, fixed arguments, CPU, memory, disk and time limits, and cleanup on failure. Treat audio input as untrusted.
5. Use TLS for deployed services, least-privilege database, Redis and storage credentials, private buckets, and short-lived delivery grants. Define revocation and storage lifecycle behavior before enabling delivery.

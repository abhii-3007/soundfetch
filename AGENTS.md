# SoundFetch engineering instructions

Apply these instructions to every task in this repository.

- Never expose credentials to the frontend. Keep provider, database, Redis, and storage credentials in server-only configuration. Treat all browser environment variables and build artifacts as public.
- Never commit secrets. Use placeholders in tracked examples. Redact secrets, raw configuration values, authorization headers, and presigned URLs from logs and errors.
- Validate all untrusted inputs at their trust boundaries, including request parameters, provider responses, queue payloads, and media. Use Zod for structured input and enforce size, type, and timeout limits.
- Never implement arbitrary remote URL downloads. Accept validated provider identifiers and resolve authorized assets server-side through approved integrations.
- Integrate only authorized audio providers. Review current provider terms and record the allowed uses in [provider compliance](docs/PROVIDER_COMPLIANCE.md) before enabling an integration.
- Never bypass DRM, provider restrictions, or download permissions. Require affirmative authorization for the exact recording, user, territory, and intended processing and delivery.
- Never use fabricated search results or fake download progress in production. Keep fixtures confined to tests and report progress from durable job state.
- Never silently ignore errors or disable failing tests. Fix regressions and report any checks that remain blocked.
- Preserve existing working functionality. Prefer simple, maintainable architecture and reuse existing code where it fits.
- Run linting, type checking, tests, and builds after relevant modifications. Run formatting and the affected infrastructure or Prisma checks as well. Report the actual results.

# Roadmap

1. **Foundation.** Establish strict workspace tooling, local infrastructure, environment validation, smoke tests, and documented trust boundaries.
2. **Catalog discovery.** Build song-name search against an approved independent catalog. Add provenance, explicit unavailable/error states, request validation, and provider rate limits.
3. **Optional identification.** Add Spotify metadata identification only if the proposed SoundFetch workflow is permitted. Implement unambiguous recording selection, explicit uncertainty, and user confirmation when needed.
4. **Authorized delivery.** Add the durable rights model and job state, BullMQ worker, isolated FFmpeg, private storage, and access-checked delivery. Test retries, revocation, denied rights, and cross-user access.
5. **Launch readiness.** Verify deployment security, monitoring, backup and restore, dependency advisories, provider terms, and production performance.

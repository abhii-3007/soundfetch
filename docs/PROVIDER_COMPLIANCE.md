# Provider compliance

No integrations are enabled in this phase. Revisit this register and review the current terms before enabling any integration or changing how provider data is used.

| Provider                   | Approval status                                                        | Candidate use                                                                                                                            |
| -------------------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Spotify                    | Pending review of the complete product flow and any required approvals | Metadata identification where terms and approvals permit it. Spotify playback and preview media are excluded from the download pipeline. |
| Independent audio catalogs | No approved providers                                                  | Catalog search and delivery from explicitly authorized recordings, within permitted users, territories, formats, and retention windows.  |

For Spotify, review developer terms, policy, endpoint restrictions, quota/access mode, attribution, linking, cache and deletion obligations, and whether product context and catalog matching are permitted. Track metadata and identifiers confer no download rights. [Spotify Developer Terms](https://developer.spotify.com/terms) · [Spotify Developer Policy](https://developer.spotify.com/policy) · [Get Track reference](https://developer.spotify.com/documentation/web-api/reference/get-track)

Before enabling any catalog, record who reviewed it, the terms or agreement version and date, permitted endpoints and uses, proof of recording-level authorization, and controls for geography, eligibility, MP3 transcoding, temporary copies, caching, delivery, attribution, and takedowns. Vendor approval for a catalog API is separate from permission to transform and deliver an asset.

Treat unknown, expired, changed, or withdrawn rights as unavailable. Enforce permissions at job admission, before fetching and processing, and before delivery. Cancel pending work or revoke access where supported, and follow the recorded deletion and retention obligations.

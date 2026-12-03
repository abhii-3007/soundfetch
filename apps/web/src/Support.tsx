export const pages = {
  '/about': 'About',
  '/faq': 'FAQ',
  '/privacy': 'Privacy',
  '/terms': 'Terms',
  '/rights': 'Rights & copyright',
} as const
export type SupportPath = keyof typeof pages
function Reporting() {
  return (
    <>
      <h2>Report a recording</h2>
      <p>
        Online rights reporting is unavailable in this deployment. Keep the
        recording title, source link, and evidence of your rights for your
        report.
      </p>
    </>
  )
}
export function Support({ path }: { path: SupportPath }) {
  return (
    <article className="reading">
      <a href="/">← Discover</a>
      <h1>{pages[path]}</h1>
      {path === '/about' && (
        <>
          <p>
            SoundFetch helps listeners identify a recording and find independent
            catalogs that offer it for authorized download.
          </p>
          <h2>Choose the recording</h2>
          <p>
            Compare the artist, album, duration and version before selecting a
            source. Each source sets its own preview, download and quality
            permissions.
          </p>
        </>
      )}
      {path === '/faq' &&
        [
          [
            'What can I search for?',
            'Enter a song name or paste a Spotify track link to request identification.',
          ],
          [
            'Which tracks can I download?',
            'An independent catalog must authorize MP3 delivery for the exact recording. Availability and quality depend on the source.',
          ],
          [
            'Where are my files?',
            'Open Downloads to check processing status and save a completed file. Your browser controls where it is saved.',
          ],
          [
            'Why is a service unavailable?',
            'Provider access and download availability depend on this deployment. If the service is temporarily offline, retry after reconnecting.',
          ],
        ].map(([q, a]) => (
          <details key={q}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      {path === '/privacy' && (
        <>
          <p>Privacy policy template · Draft for operator review</p>
          <h2>Information and purpose</h2>
          <p>
            SoundFetch sets an HttpOnly cookie when you request a processed
            download. The service stores a hash of the cookie credential, its
            expiration, and the recording, permission reference and job state
            needed to process downloads and enforce quotas. History is tied to
            this browser profile. It is shared between tabs on the same site and
            does not sync across browsers or devices.
          </p>
          <p>
            Enabled catalog providers receive the queries needed to return
            results. MusicBrainz results can be cached for 15 minutes. Spotify
            identification sends the track identifier to Spotify when enabled.
            SoundFetch does not save a per-user search history or collect a
            browser fingerprint. Session rate limiting uses short-lived, keyed
            network-address counters in Redis. API logs record operational
            details such as request IDs, timing and error codes.
          </p>
          <h2>Retention and requests</h2>
          <p>
            Sessions expire after 24 hours by default. The operator may
            configure a shorter or longer duration, up to seven days. Removing
            history hides the entries immediately, cancels active jobs and
            blocks new file links. The worker removes temporary copies and
            purges the expired session and its job records. Removed jobs may be
            held until their 24-hour quota window closes or the session expires,
            whichever comes first. A file link already issued can remain usable
            for up to 30 seconds. Files you saved stay on your device.
          </p>
          <p>
            [Operator] must publish its identity, processors, legal bases, log
            and backup retention, applicable rights, and a monitored privacy
            contact before launch.
          </p>
        </>
      )}
      {path === '/terms' && (
        <>
          <p>Terms of use template · Draft for operator review</p>
          <h2>Using SoundFetch</h2>
          <p>
            [Operator] offers discovery and authorized downloads subject to
            source permissions. A download grants only the uses permitted by its
            license.
          </p>
          <h2>Operator details</h2>
          <p>
            Complete the effective date, eligibility, jurisdiction, service
            limitations, dispute procedures and support contact before
            publication.
          </p>
        </>
      )}
      {path === '/rights' && <Reporting />}
    </article>
  )
}

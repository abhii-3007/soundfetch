import { useMutation } from '@tanstack/react-query'
import { Button, Input } from '@soundfetch/ui'
import { api } from './api'
export const pages = {
  '/about': 'About',
  '/faq': 'FAQ',
  '/privacy': 'Privacy',
  '/terms': 'Terms',
  '/rights': 'Rights & copyright',
} as const
export type SupportPath = keyof typeof pages
function Reporting() {
  const report = useMutation({ mutationFn: api.report })
  return (
    <>
      <p>
        Identify the recording and the specific source when reporting a rights
        issue. Include your relationship to the rights holder and evidence
        supporting your request.
      </p>
      <h2>Report a recording</h2>
      {report.data ? (
        <p role="status">Report received. Reference {report.data.id}.</p>
      ) : (
        <form
          className="report-form"
          onSubmit={(e) => {
            e.preventDefault()
            const fields = new FormData(e.currentTarget)
            report.mutate({
              contact: String(fields.get('contact')),
              recording: String(fields.get('recording')),
              details: String(fields.get('details')),
            })
          }}
        >
          <Input
            label="Contact email"
            name="contact"
            type="email"
            required
            maxLength={254}
          />
          <Input
            label="Recording title or source ID"
            name="recording"
            required
            maxLength={200}
          />
          <label htmlFor="details">
            Rights affected and supporting evidence
          </label>
          <textarea
            id="details"
            className="sf-input"
            name="details"
            rows={5}
            required
            maxLength={4000}
          />
          <Button type="submit" loading={report.isPending}>
            Submit report
          </Button>
          {report.error && (
            <p role="alert">
              Report could not be submitted. Your entries are still here.
            </p>
          )}
        </form>
      )}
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
            'The catalog or download service may be offline or awaiting integration. Retry later.',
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
            [Operator] processes search requests, session identifiers and
            download records to identify recordings, enforce permissions and
            deliver files. Describe the deployed services, processors and lawful
            bases here.
          </p>
          <h2>Retention and requests</h2>
          <p>
            Specify retention periods, deletion procedures, applicable rights
            and a monitored privacy contact before publication.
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

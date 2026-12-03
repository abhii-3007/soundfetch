import { Compass, ArrowDownToLine, ShieldCheck } from 'lucide-react'
import { SoundMark } from '@soundfetch/ui'
import { useEffect } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { SearchBox, Results } from './Catalog'
import { History } from './History'
import { pages, Support, type SupportPath } from './Support'
function RecordArt() {
  return (
    <div className="record-art" aria-hidden="true">
      <div className="record-sleeve" />
      <div className="vinyl">
        <div className="vinyl-label">
          <SoundMark />
        </div>
      </div>
      <span className="crop crop-top" />
      <span className="crop crop-bottom" />
    </div>
  )
}
export function App() {
  const path = location.pathname.replace(/\/$/, '') || '/'
  const input = new URLSearchParams(location.search).get('q') ?? ''
  const reduced = useReducedMotion()
  useEffect(() => {
    const name =
      path === '/search'
        ? 'Search'
        : path === '/downloads'
          ? 'Downloads'
          : (pages[path as SupportPath] ?? 'Page not found')
    document.title = path === '/' ? 'SoundFetch' : name + ' · SoundFetch'
  }, [path])
  return (
    <>
      <a href="#content" className="skip">
        Skip to content
      </a>
      <header className="masthead">
        <div className="page-width masthead-inner">
          <a href="/" className="wordmark">
            <SoundMark />
            SoundFetch
          </a>
          <nav aria-label="Main navigation">
            <a
              href="/"
              aria-current={
                ['/', '/search'].includes(path) ? 'page' : undefined
              }
            >
              <Compass />
              Discover
            </a>
            <a
              href="/downloads"
              aria-current={path === '/downloads' ? 'page' : undefined}
            >
              <ArrowDownToLine />
              Downloads
            </a>
          </nav>
        </div>
      </header>
      <motion.main
        id="content"
        className="page-width shell"
        initial={reduced ? false : { opacity: 0.8, y: 3 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18 }}
      >
        {path === '/' ? (
          <>
            <section className="cover">
              <div className="cover-copy">
                <div className="section-kicker">
                  <span />
                  Music discovery
                </div>
                <h1>SoundFetch</h1>
                <p>
                  Find the recording you love.
                  <br />
                  Bring it to your library.
                </p>
              </div>
              <RecordArt />
            </section>
            <SearchBox />
            <section className="rights-note">
              <ShieldCheck />
              <div>
                <h2>Authorized downloads</h2>
                <p>
                  Choose an independent catalog source with MP3 download
                  permission. Spotify links identify recordings. Available
                  formats and previews depend on the source.
                </p>
              </div>
            </section>
          </>
        ) : path === '/search' ? (
          <>
            <h1 className="page-title">Search</h1>
            <SearchBox initial={input} />
            {input && <Results input={input} />}
          </>
        ) : path === '/downloads' ? (
          <History />
        ) : Object.hasOwn(pages, path) ? (
          <Support path={path as SupportPath} />
        ) : (
          <article className="reading">
            <p>404</p>
            <h1>Page not found</h1>
            <a href="/">Return to Discover</a>
          </article>
        )}
      </motion.main>
      <footer className="page-width shell-footer">
        <span className="footer-mark">
          <SoundMark />
          SoundFetch
        </span>
        <nav aria-label="Information">
          {Object.entries(pages).map(([url, label]) => (
            <a key={url} href={url}>
              {label}
            </a>
          ))}
          {import.meta.env.DEV && <a href="/design-system">Design system</a>}
        </nav>
      </footer>
    </>
  )
}

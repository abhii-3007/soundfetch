import { PageTitle } from '@soundfetch/ui'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'

const root = document.getElementById('root')
if (!root) throw new Error('Missing application root element')

createRoot(root).render(
  <StrictMode>
    <main className="mx-auto max-w-3xl px-6 py-20">
      <PageTitle>SoundFetch</PageTitle>
      <p className="mt-4 text-slate-600">
        Music discovery and downloads are not available yet.
      </p>
    </main>
  </StrictMode>,
)

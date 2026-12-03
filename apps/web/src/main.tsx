import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { retryRead } from './api'
import './styles.css'

try {
  sessionStorage.removeItem('soundfetch.download.session')
} catch {
  // This browser has disabled session storage.
}

const Showcase = import.meta.env.DEV ? lazy(() => import('./Showcase')) : null
const client = new QueryClient({
  defaultOptions: {
    queries: { retry: retryRead, staleTime: 10000 },
    mutations: { retry: false, networkMode: 'always' },
  },
})
const root = document.getElementById('root')
if (!root) throw new Error('Missing application root element')
createRoot(root).render(
  <StrictMode>
    {Showcase && location.pathname === '/design-system' ? (
      <Suspense
        fallback={
          <main aria-busy="true" className="showcase page-width">
            Loading components…
          </main>
        }
      >
        <Showcase />
      </Suspense>
    ) : (
      <QueryClientProvider client={client}>
        <App />
      </QueryClientProvider>
    )}
  </StrictMode>,
)

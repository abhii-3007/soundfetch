import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles.css'

const Showcase = import.meta.env.DEV ? lazy(() => import('./Showcase')) : null
const client = new QueryClient({
  defaultOptions: {
    queries: { retry: false, staleTime: 10000 },
    mutations: { retry: false },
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

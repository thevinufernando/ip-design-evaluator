import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { BlockProvider } from './lib/BlockProvider.tsx'
import { EnvProvider } from './lib/EnvProvider.tsx'
import { JobsProvider } from './lib/JobsProvider.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <EnvProvider>
      <JobsProvider>
        <BlockProvider>
          <App />
        </BlockProvider>
      </JobsProvider>
    </EnvProvider>
  </StrictMode>,
)

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

import { PreferencesProvider } from './context/PreferencesProvider.jsx'
import { settingsApi } from './services/api'
import { syncSiteIcon } from './utils/siteIcon'

// The store's favicon, in a tab the API server didn't send (dev server).
syncSiteIcon(settingsApi.getPublic);

// A tab opened before the admin was rebuilt still asks for the old page
// files, which the rebuild deleted. Reload once to pick up the new build
// instead of showing "Page crashed". The time guard stops a reload loop if
// a file is genuinely missing — the page's error screen shows instead.
const CHUNK_RELOAD_KEY = 'toca_admin_chunk_reload';
window.addEventListener('vite:preloadError', () => {
  try {
    const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0);
    if (Date.now() - last < 10000) return;
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
  } catch { /* storage blocked: still reload once */ }
  window.location.reload();
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <PreferencesProvider>
      <App />
    </PreferencesProvider>
  </StrictMode>,
)


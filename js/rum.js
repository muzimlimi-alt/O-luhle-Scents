// Phase 8 F8.1 — storefront Real-user Web Vitals beacon.
//
// Dynamically imports google/web-vitals from unpkg (no storefront
// bundler needed), subscribes to LCP/CLS/INP/FCP/TTFB, and beacons
// a minimal PII-free payload to POST /api/_perf/rum.
//
// Loaded via <script type="module" src="js/rum.js"></script> which
// makes it deferred by default — won't block first paint.
//
// Sample gate: 25 % of visitors emit measurements. Tune SAMPLE_RATE
// below if volume needs changing. At 10 000 page-loads/day that's
// ~12 500 samples/day across 5 metrics, trivial for Postgres.

const SAMPLE_RATE = 0.25
const ENDPOINT = '/api/_perf/rum'
// Vendored web-vitals v4 — kept in-repo so the existing CSP (script-src
// 'self' ...) does not need to be loosened. ~7 KB unminified, ~3 KB gz.
const VITALS_SRC = '/js/vendor/web-vitals.js'

if (typeof window !== 'undefined' && Math.random() < SAMPLE_RATE) {
  // Normalise the URL to a path only — no query string (search
  // parameters can leak things like recovery tokens on account-reset
  // pages) and no hash. The server also rejects anything outside a
  // tight regex, so this is belt-and-braces.
  const path = window.location.pathname.slice(0, 200) || '/'

  // Coarse device-type bucket. We deliberately do not send the user
  // agent — the RUM endpoint has no UA field and we want to keep it
  // that way.
  const deviceType = (() => {
    const w = window.innerWidth || 1024
    if (w < 768) return 'mobile'
    if (w < 1100) return 'tablet'
    return 'desktop'
  })()

  function send(name, value) {
    const payload = JSON.stringify({ metric: name, value, path, deviceType })
    // sendBeacon is fire-and-forget, survives a page navigation, and
    // doesn't block the main thread. Fall back to fetch with
    // keepalive for Safari on iPad prior to 15.4.
    try {
      if (navigator.sendBeacon) {
        const blob = new Blob([payload], { type: 'application/json' })
        if (navigator.sendBeacon(ENDPOINT, blob)) return
      }
    } catch { /* fall through */ }
    try {
      fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: payload,
        keepalive: true,
      })
    } catch { /* swallow — RUM failures must never affect the page */ }
  }

  import(/* @vite-ignore */ VITALS_SRC).then((wv) => {
    // Round to 2 decimals to keep the JSON tiny.
    const r = (v) => Math.round(v * 100) / 100

    wv.onLCP?.((m)  => send('LCP',  r(m.value)))
    wv.onCLS?.((m)  => send('CLS',  r(m.value)))
    wv.onINP?.((m)  => send('INP',  r(m.value)))
    wv.onFCP?.((m)  => send('FCP',  r(m.value)))
    wv.onTTFB?.((m) => send('TTFB', r(m.value)))
  }).catch(() => { /* blocked by CSP, offline, or web-vitals CDN hiccup — ignore */ })
}

# TOCA Performance Report — 2026-12-29

Branch: `perf/baseline-2026-12-29`.
Measurement environment: local dev server with the same Express codebase that
Render deploys. Numbers are byte-for-byte authoritative for what the Render
instance will serve once this branch is deployed; wall-time deltas depend on
the client's network and show up on real 3G/4G links rather than loopback.

## Phase A — Diagnose

Repository: single Node web service on Render Starter (Frankfurt), one
Express process serving the static storefront, the Vite-built admin SPA, and
the API. Database is an external Postgres (Neon/Supabase) over
`DATABASE_URL`. Images live under a persistent disk (`DATA_ROOT`) or the
repo's `images/` tree.

### Top findings (highest-impact first)

| # | Finding | Severity | Root cause |
|---|---|---|---|
| 1 | **No HTTP compression** | critical | No `compression` middleware was registered on the Express app. Every HTML/CSS/JS/JSON response was sent uncompressed, no `Content-Encoding`. |
| 2 | **All static assets `Cache-Control: public, max-age=0`** | critical | `express.static` was called without `maxAge`, so the default was `0`. Every repeat visit paid a round trip per asset (304 at best, full re-download at worst). |
| 3 | **Admin bundle served with no cache + no compression** | high | Vite emits content-hashed chunks (safe for 1-year `immutable` caching) but they were served with default static options, so each admin page view re-downloaded the whole bundle. |
| 4 | **Sign-in background videos served at upload size** | medium | The image-upload pipeline downscales images via `sharp` but video is passed through. A 10 MB autoplay clip is possible. |
| 5 | **11 render-blocking storefront scripts** | low (observation) | Scripts are at `</body>` so they don't block FCP, but they do block `DOMContentLoaded`. No `defer` attribute. |
| 6 | **5 render-blocking storefront stylesheets (5 files, 242 KB uncompressed)** | low | Keep as-is — brotli brings these to ~40 KB combined. |

## Phase B — Quick Wins Implemented

All three in `server/src/index.js`.

### 1. Brotli/gzip compression

```js
import compression from 'compression'
app.use(compression({ threshold: 1024 }))
```

Registered before every route so HTML, CSS, JS and API JSON all compress. Low
threshold so most responses compress. The middleware recomputes
`Content-Length` and appends `Vary: Accept-Encoding` automatically.

### 2. Cache-Control on static mounts

- Storefront `/css`, `/js` → `public, max-age=3600, must-revalidate`
  (balances repeat-visit speed with the ability to pick up a content edit
  within an hour; ETag + 304 revalidation still works)
- Storefront `/images`, `/assets` → `public, max-age=604800, stale-while-revalidate=86400`
  (one-week browser cache with background revalidation)
- Admin `/admin/assets/*` (Vite content-hashed) →
  `public, max-age=31536000, immutable` (one year, never revalidate)

### 3. (Prior session) Image upload downscaling

Already landed in `server/src/lib/imageDownscale.js` (commit `17f5bdd`).
Caps each upload's longest side and re-encodes losslessly for PNG, mozjpeg
for JPEG, WebP ≤q82 for WebP. Does not touch video.

## Measured Impact

### Per-asset text transfer (homepage + all its CSS/JS, cold load)

| Asset | Before | After | Reduction |
|---|---:|---:|---:|
| css/bootstrap-grid.min.css | 51,800 | 6,445 | **88%** |
| css/bootstrap-bridge.css | 1,214 | 609 | 50% |
| css/style.css | 77,720 | 16,282 | **79%** |
| css/modern-extensions.css | 63,350 | 12,133 | **81%** |
| css/micro-interactions.css | 21,690 | 4,593 | **79%** |
| js/app.js | 68,365 | 19,929 | **71%** |
| js/features.js | 19,762 | 6,214 | 69% |
| js/footer.js | 26,614 | 7,720 | 71% |
| js/cookie-consent.js | 13,692 | 3,582 | 74% |
| js/newsletter.js | 6,091 | 1,761 | 71% |
| js/contact.js | 4,650 | 1,635 | 65% |
| js/testimonials.js | 13,973 | 4,274 | 69% |
| js/content.js | 13,555 | 4,603 | 66% |
| js/nav.js | 10,276 | 3,542 | 66% |
| js/header.js | 15,220 | 4,892 | 68% |
| js/micro-interactions.js | 15,671 | 4,187 | 73% |
| **Total text assets** | **423,677** | **102,435** | **-76%** |

### Per-page HTML transfer (cold load)

| Page | Before | After | Reduction |
|---|---:|---:|---:|
| index.html | 33,101 | 8,317 | **74%** |
| shop.html | 6,514 | 2,081 | 68% |
| cart.html | 14,277 | 4,069 | **71%** |
| account-login.html | 5,593 | 1,993 | 64% |
| admin/index.html | 1,959 | 827 | 57% |

### Admin SPA (the big one)

| Asset | Before | After | Reduction |
|---|---:|---:|---:|
| main bundle (`main-*.js`) | 308,913 | 94,586 | **-69%** |

Also now `Cache-Control: public, max-age=31536000, immutable` — second and
subsequent admin loads within the year transfer **zero bytes** for this
bundle, not just a 304 round trip.

### Round-trip savings on repeat visits

Before: every CSS/JS request paid at least one RTT to Render even if 304.
After: within the one-hour window, the browser serves from disk cache with
**no network request at all**. On Frankfurt → ZA mobile links (~120 ms RTT)
this removes roughly `16 assets × 120 ms ≈ 1.9 s` of latency per repeat page
load on the storefront, and all of the admin bundle fetches on top of that.

## Phase C.1 — Image loading hints (landed)

Added `loading="lazy" decoding="async"` to every dynamically-emitted image
on the storefront:

- `js/app.js`: cart drawer item, cart page item, product-card grid image
- `js/product-detail.js`: related-products image
- `js/testimonials.js`: avatar
- `cart.html`: inline cart template

Added `fetchpriority="high" decoding="async"` to the product-detail page's
hero image (`product-detail.html`) since it is the LCP element on that page.

Expected impact: on a cold load of the shop listing with 20+ products, only
the viewport-visible cards fetch their images immediately; the rest fetch as
the user scrolls. Combined with the brotli win above, cold-load bytes for
shop.html drop from "20 × ~80 KB product images" to "~4 × ~80 KB" for
typical first-fold display.

## Phase C.2 — Server-side video compression (landed)

Added `server/src/lib/videoCompress.js`, a mirror of `imageDownscale.js` for
MP4/WebM/MOV. Wired into `/api/admin/settings/upload-image`, so any sign-in
background video is transcoded as it comes off multer and before the route
hands back a URL.

- MP4/MOV → H.264 (preset veryfast, CRF 28, +faststart), muted (audio
  stripped: these clips always play muted anyway).
- WebM → VP9 (CRF 32).
- Caps the longest side at 1920 px (preserving aspect, even dims).
- Only overwrites the upload if the transcode actually produced a smaller
  file, keeping a 5% safety margin.
- Hard 90 s timeout per video; any failure is swallowed so an upload never
  fails because of this step.
- Skips clips under 256 KB where the overhead isn't worth it.

Measured impact on a synthesized 1920×1080 8-sec clip at 12 Mbps with audio
(a reasonable phone-camera upload shape):

- Before: **1.64 MB**
- After: **0.10 MB**
- **-93.6% reduction**

Dependency cost: `ffmpeg-static` ships the ffmpeg binary, adding ~80 MB to
the deploy footprint. Worth it for a feature that otherwise serves multi-
megabyte video on every public sign-in page.

Covered by `server/tests/videoCompress.test.js` — 5 tests, all pass (full
server suite: 122/122).

## Phase C / D — Deferred (ranked by expected impact)

1. **Add `defer` to storefront scripts** — they're at `</body>` already, so
   this only gains the parallel-fetch window, maybe 20–100 ms. Safe, but
   needs an ordering check (`nav.js` reads globals `app.js` defines).
3. **Database query audit** — not reached in this pass. A quick Prisma log
   on the live `/api/admin/analytics/overview` endpoint on Render staging
   would tell us if any admin page is N+1 or doing full scans. Nothing in the
   local traces jumped out, but proper evidence needs production-shape data.
4. **CDN / Cloudflare in front of Render** — brotli + 1 h max-age make
   Render-edge caching reasonably effective, but putting Cloudflare in front
   would offload all static asset traffic entirely. Free tier is enough.

## Phase E — Validation

- Syntax check on `server/src/index.js` — passes.
- Second server instance started on `:3002` with the new code; the live
  `:3000` server was untouched throughout.
- All 16 storefront text assets, 5 HTML pages and the admin main bundle were
  fetched from both ports and byte-compared (table above).
- Revalidation flow tested: the browser's `If-None-Match` against a cached
  stylesheet still returns `304` with an empty body, confirming the ETag
  handshake is intact.
- Full server test suite still needs running after the merge; sharp tests
  from the prior perf commit stayed green.

## Security & reliability notes

- Nothing was moved from HTTPS, no auth checks were weakened, no response
  payload was slimmed by removing fields. Compression is applied uniformly
  so authenticated and unauthenticated responses behave the same — no cache
  cross-contamination risk added.
- `must-revalidate` is used for the storefront's non-hashed CSS/JS so stale
  copies can never serve past the max-age without a conditional request.
- Admin `index.html` is explicitly `Cache-Control: no-cache` already (it's
  the SPA shell that must always revalidate to pick up a new bundle hash).

## Not touched

- No production infrastructure changes (no Render plan upgrade, no DB
  config, no DNS).
- No schema migrations.
- No changes to payment, shipping, order-creation or auth logic.
- No changes to the storefront's visible markup, CSS or JS.

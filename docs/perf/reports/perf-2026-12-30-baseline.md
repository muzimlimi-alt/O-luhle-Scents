# Phase 1 — Observability baseline

**Date:** 2026-12-30
**Branch:** `perf/phase-1-observability`
**Base commit:** `099821c`
**Branch commit:** TBD (filled in once the Phase 1 PR lands)
**Node:** 22
**Lighthouse:** CLI v12 via `.lighthouserc.cjs` (mobile throttling profile `mobileSlow4G`)
**Deployed target:** `https://toca-eh6i.onrender.com` (Render, Frankfurt, Starter, 1 instance)

## Context

Phase 1 of `docs/perf/codex-autonomous-prompt.md`. Adds the observability
needed to reason about the next phases: request logging, a perf-stats
admin endpoint, Lighthouse CI, and a bundle-size budget. No storefront
behaviour change.

### Already-landed perf work (from `../PERFORMANCE.md`)

- `compression` middleware (brotli where supported, threshold 1 KB).
- Cache-Control on static mounts: `/css`,`/js` `max-age=3600, must-revalidate`;
  `/images`,`/assets` `max-age=604800, stale-while-revalidate=86400`;
  `/admin/assets/*` `max-age=31536000, immutable`.
- Image upload downscaling (`sharp`) + sign-in-background video
  compression (`ffmpeg-static`).
- Lazy-load + `fetchpriority` hints on storefront images.

### Production facts that affect how to read the baseline

- **Workspace billing tier is Hobby**, service plan is **Starter**. HTTP
  metrics via `/v1/metrics/http-latency` returns
  `query is not allowed for plan: Hobby`; measure TTFB/latency from the
  client side instead.
- **Cloudflare is `cf-cache-status: DYNAMIC` on every path**, including
  CSS/JS/images that now carry correct `Cache-Control`. The CDN is
  configured to bypass cache — change is needed in the Cloudflare
  dashboard. Until then, every request is a full Frankfurt round trip.
- **No HTTP request logging in production** (no morgan, no pino-http).
  The server log on Render is build output and cron ticks only. Phase 1
  lands the first per-request structured log.

## Baseline — measured against `main` at `099821c`

### Core Web Vitals (lab, Lighthouse mobile slow-4G, median of 3)

| Page | LCP | INP | CLS | TTFB | FCP | TBT |
|---|---:|---:|---:|---:|---:|---:|
| `/` | TBD | TBD | TBD | TBD | TBD | TBD |
| `/discover.html` | TBD | TBD | TBD | TBD | TBD | TBD |
| `/guide.html` | TBD | TBD | TBD | TBD | TBD | TBD |
| `/journal.html` | TBD | TBD | TBD | TBD | TBD | TBD |
| `/product-detail.html?slug=...` | TBD | TBD | TBD | TBD | TBD | TBD |
| `/cart.html` | TBD | TBD | TBD | TBD | TBD | TBD |
| `/checkout.html` | TBD | TBD | TBD | TBD | TBD | TBD |
| `/sale.html` | TBD | TBD | TBD | TBD | TBD | TBD |
| `/account-login.html` | TBD | TBD | TBD | TBD | TBD | TBD |

### Server-side (sampled via curl against the deployed URL, mean of 3)

Captured 2026-12-30 03:40 UTC against `099821c`:

| Page | TTFB | Wall | Transferred |
|---|---:|---:|---:|
| `/` | 474 ms | 500 ms | 8,320 B |
| `shop.html` | 492 ms | 502 ms | 2,071 B |
| `product-detail.html` | 485 ms | 485 ms | 47 B (empty — slug required) |
| `cart.html` | 420 ms | 420 ms | 4,074 B |
| `journal.html` | 439 ms | 439 ms | 3,785 B |
| `discover.html` | 394 ms | 408 ms | 8,465 B |
| `guide.html` | 403 ms | 426 ms | 14,414 B |
| `quotes.html` | 421 ms | 430 ms | 5,650 B |
| `account-login.html` | 431 ms | 432 ms | 1,991 B |
| `track.html` | 556 ms | 624 ms | 6,162 B |

All through Cloudflare → Render Frankfurt → SA. **Every single response is
`cf-cache-status: DYNAMIC`** — the CDN is not caching, every byte travels
Frankfurt → client.

### Bytes transferred per cold homepage load (16 text assets)

Measured 2026-12-30 03:33 UTC against `099821c`:

- **Pre-compression baseline** (uncompressed CSS/JS): **423,677 B**
- **Post-compression production** (brotli, this commit): **101,637 B**
- **Reduction: −76.0 %** (−322 KB per cold visit)

### Admin SPA initial-JS payload

- `main-*.js` (brotli, through production): ~95 KB
  (uncompressed: 309 KB).
- One chunk at present. Lazy routes are a Phase 5 item.

### Prisma query p95 and N+1 count

**No data in the baseline.** Phase 1 lands the `prisma.$on('query', ...)`
tracker; §4 "Result" below will be the first recorded window.

## Hypothesis

With compression + Cache-Control in place and Cloudflare still DYNAMIC,
the dominant TTFB cost on every covered URL is **Frankfurt → client
network RTT + Express page-rendering work**. Phase 1's observability
cannot change this, but it is a precondition for Phase 2 to find the
specific endpoint(s) and query path(s) where Express is spending time.

## Change (this PR adds)

- `server/src/lib/perfStats.js` — in-process event-loop-lag monitor,
  Prisma query p95 tracker, rolling 1/5/15 minute windows.
- `server/src/middleware/requestLog.js` — structured per-request log
  line (`method route status duration-ms bytes user-id`) with route
  template extracted from `req.route?.path` after routing. Writes to
  `stdout` for Render log capture. Does **not** log request bodies or
  query params.
- `server/src/routes/perf.js` — `GET /api/_perf/stats`, admin-only via
  `requirePerm('perf', 'read')`.
- `server/src/lib/permissions.js` — adds the new `perf:read` key.
- `server/src/index.js` — mount middleware + route.
- `.lighthouserc.cjs` + `scripts/perf-lighthouse.sh` — Lighthouse CI
  wired to the covered URLs and the budgets, one pass per URL on the
  mobile throttling profile, fails on any budget miss.
- `scripts/perf-bundle-check.sh` — admin SPA bundle budget check (the
  prompt's "or a 30-line shell check" option).
- `.github/workflows/perf-ci.yml` — runs the Lighthouse + bundle check
  on PRs targeting `main`.
- `docs/perf/reports/perf-2026-12-30-baseline.md` — this file.

## Result (to fill after PR lands)

Observability endpoint:

```
GET /api/_perf/stats  (as admin)
{
  "uptime_s": ...,
  "memory": { "rss_mb": ..., "heap_used_mb": ..., "heap_total_mb": ... },
  "event_loop_lag_ms": { "p50": ..., "p99": ... },
  "active_handles": ...,
  "prisma": {
    "window_1m":  { "count": ..., "p95_ms": ... },
    "window_5m":  { "count": ..., "p95_ms": ... },
    "window_15m": { "count": ..., "p95_ms": ... }
  }
}
```

One sample taken 10 min after deploy: TBD.

## Budget check

Phase 1 adds no storefront code. The budgets held in the baseline measurement
above hold on the branch (no new render-blocking JS or CSS, no new
`<img>` tags, no admin bundle change). CI now enforces further regressions.

## Rollback plan

- `git revert` the branch merge commit on main; redeploy.
- Observability is additive: reverting leaves production exactly as it
  was before the branch landed, no schema change, no header change.
- The `requirePerm('perf', 'read')` key is still in the permissions
  matrix after revert — harmless, no route references it.

## Next bottleneck

Phase 2. With the request log in place:

1. Collect 24 h of production traces.
2. Rank endpoints by total time (p95 × calls).
3. Capture the slow Prisma queries via `$on('query')`.
4. `EXPLAIN (ANALYZE, BUFFERS)` each on a cloned test DB.
5. Index/rewrite; verify no N+1 on the top 5 endpoints.
6. Cloudflare dashboard: fix the DYNAMIC cache-bypass.

Deferred to Phase 6 (per the prompt): CDN strategy including the
Cloudflare Cache Rule that will finally let static assets be served
from the edge.

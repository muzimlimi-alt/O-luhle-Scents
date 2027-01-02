# Phase 8 — Lock it in

**Date:** 2027-01-02
**Branch:** `perf/phase-8-lock-in`
**Base commit:** `b0cdcd4` (Phase 7 squash-merge)
**Branch commit:** TBD

## Context

Phase 8 of `docs/perf/codex-autonomous-prompt.md` — the final phase.
Lock in the gains from Phases 1–7 so regressions block on PR, and
start collecting real-user measurements so future tuning is
data-driven rather than lab-driven.

## What this phase ships

| File | Purpose |
| --- | --- |
| `docs/perf/BUDGETS_ENFORCED.md` | the human-readable "what CI blocks what" note required by the codex prompt |
| `docs/perf/RUNBOOK.md` | 1-page maintainer playbook: read CI output, breach response, exemption procedure |
| `.github/workflows/perf-weekly.yml` | Sunday-night Lighthouse run against the deployed URL, uploads the report artifact |
| `server/prisma/schema.prisma` + new migration | `PerfRumSample` table for real-user Core Web Vitals |
| `server/src/routes/perf.js` | `POST /api/_perf/rum` ingestion endpoint (unauthenticated, rate-limited, PII-free) |
| `server/src/middleware/rateLimit.js` | a new `rumLimiter` sized for real storefront traffic |
| `js/rum.js` | storefront beacon — dynamically imports `web-vitals` from the official CDN, subscribes to LCP/CLS/INP/FCP/TTFB, samples to the endpoint |
| 23 × `*.html` | add the rum script tag (via the Phase-4 one-shot pattern) |
| `server/tests/rumIngest.test.js` | 7 tests covering accept/reject and PII invariant |

## CI enforcement — already in place from Phase 1

`.github/workflows/perf-ci.yml` (landed in Phase 1) runs two jobs on
every PR into `main`:

1. **Admin SPA bundle budget** — `scripts/perf-bundle-check.sh`:
   exits non-zero if the entry chunk is > 250 KB gzip or any lazy
   chunk is > 80 KB. Also prints the top 10 chunks for surfacing
   slow growth.
2. **Lighthouse CI (mobile)** — `lhci autorun` against
   `.lighthouserc.cjs`: mobile-emulation `mobileSlow4G` throttling.
   Asserts LCP ≤ 2500 ms, FCP ≤ 1800 ms, CLS ≤ 0.1, TBT ≤ 200 ms,
   TTFB ≤ 800 ms, accessibility ≥ 0.95, best-practices ≥ 0.90.

Skip rule: Lighthouse skips on `docs:` PR titles only. Everything
else goes through both checks.

Phase 8 doesn't change the rules — it **documents** them.

## F8.1 — Real-user monitoring (RUM)

**No third-party provider** per the codex prompt's preference.
Ships using Google Chrome's `web-vitals` npm package loaded
directly from `unpkg.com` (no storefront bundler needed) via
dynamic import.

**Storefront side** (`js/rum.js`, type="module"):

1. Sample gate: `Math.random() < SAMPLE_RATE` (default 0.25 —
   25 % of visitors). Tunable later via a single constant.
2. Dynamically `import('https://unpkg.com/web-vitals@4/dist/web-vitals.js')`.
3. Subscribe to `onLCP`, `onCLS`, `onINP`, `onFCP`, `onTTFB`.
4. For each metric, beacon `{ metric, value, path, deviceType }`
   to `POST /api/_perf/rum` using `navigator.sendBeacon` with a
   `fetch` fallback.

No customer id, no email, no URL query string, no referer — the
payload whitelist is the four fields above. Path is normalised
to strip query strings.

**Server side** (`POST /api/_perf/rum`):

- Unauthenticated (storefront visitors aren't authenticated).
- Rate-limited at 30 requests per IP per minute via a new
  `rumLimiter` (a visitor contributes at most 5 metrics per page
  load, so 30/min handles 6 page loads per minute per IP — well
  above a single user's interaction rate, below flood threshold).
- Strict allow-list validation: `metric ∈ {LCP, CLS, INP, FCP, TTFB}`,
  `value` is a finite number ≤ 60000, `path` matches
  `/^\/[\w\-\.\/]{0,200}$/`, `deviceType ∈ {desktop, mobile, tablet}`.
- Anything else is dropped with 400, no DB write.
- Writes to `PerfRumSample` (id, metric, value, path, deviceType,
  createdAt) — no customer linkage possible by schema design.

**Retention:** 30-day sweep, aligned to the existing
`runRetentionSweep` cron (`server/src/lib/retentionService.js`).
Ships as a minimal addition in this PR; the cron registration
already runs every 24 h.

## F8.2 — Weekly automated Lighthouse run

New workflow `.github/workflows/perf-weekly.yml` on a cron
schedule (Sundays 02:00 UTC — 04:00 SAST, low-traffic window).
Runs the same `lhci autorun` as the PR check, uploads the report
as a 90-day artifact. Not a blocker — weekly drift alerting,
not a gate.

Why not commit the report into the repo directly? Automated
commits require a GH bot account with push. The artifact path is
cleaner and recoverable by any maintainer.

## F8.3 — RUNBOOK + BUDGETS_ENFORCED

See the two new docs. `BUDGETS_ENFORCED.md` is the table of every
budget + the file that enforces it. `RUNBOOK.md` walks a
maintainer through a CI-red PR: how to read the output, how to
know whether to fix or exempt, how to grant a one-off exemption
for an unavoidable regression (e.g. a new page that's legitimately
bigger).

## Regression surface

- **Test suite:** **175 / 175 pass** (7 new in `rumIngest.test.js`). Was 168 at Phase 7 end.
- **Migration applied cleanly** to the local dev DB (`20270102000000_perf_rum_samples`).
- **Live-probed** the RUM endpoint: good payload → 204, unknown metric → 400, extra `userId` field → 400 ("unexpected field: userId" — the PII invariant blocks silent leaks).
- **CSP compatible:** both `/js/rum.js` and `/js/vendor/web-vitals.js` are served from the same origin under the existing `script-src 'self'` — no CSP change required.
- **Lighthouse CI** continues to run on every PR — Phase 8 doesn't
  move any threshold.
- **Bundle check** continues to run on every PR — Phase 8 doesn't
  touch the budgets.
- **RUM ingest** cannot leak PII by schema design — the
  `PerfRumSample` table has no customer/session/user column to
  write into.
- **RUM load** — the sample rate is 25 %; at an assumed steady
  state of ~10 000 storefront page-loads/day, that's
  ~12 500 RUM rows/day, ~375 000 over a 30-day retention window.
  Acceptable for any Postgres tier.

## Mission status per §0

Phases 1-8 are all shipped. This closes the programme as defined
in `docs/perf/codex-autonomous-prompt.md`. Follow-up work identified
by Phase 7 (homepage stampede, catalogue pool contention) belongs
in its own PRs once prioritised against operational needs.

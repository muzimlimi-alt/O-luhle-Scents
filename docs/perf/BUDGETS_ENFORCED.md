# Performance budgets — what CI enforces

This doc is required by Phase 8 of the codex perf programme. It lists
every budget committed in `docs/perf/budgets.md`, where it is
enforced, and what blocks when it breaks.

## On every PR into `main`

Workflow: `.github/workflows/perf-ci.yml`

### Admin SPA bundle sizes

**Enforcer:** `scripts/perf-bundle-check.sh`
**Fails the job if:** any chunk breaches its budget.

| Budget | Value | Applies to |
| --- | ---: | --- |
| Initial entry JS | ≤ 250 KB gzip | The main entry chunk referenced from `admin-dashboard/dist/index.html` |
| Per lazy route chunk | ≤ 80 KB gzip | Every other `admin-dashboard/dist/assets/*.js` |

The script also prints the top-10 chunks by gzip size every run, so
CI logs flag silent growth before a breach.

### Lighthouse CI mobile scores

**Enforcer:** `@lhci/cli` configured by `.lighthouserc.cjs`.
**Target:** the deployed Render URL (overridable via
`workflow_dispatch` input `target_url`).
**Fails the job if:** any assertion below fails at median of 3 runs.

| Budget | Value | Metric id |
| --- | ---: | --- |
| Largest Contentful Paint | ≤ 2500 ms | `largest-contentful-paint` |
| First Contentful Paint | ≤ 1800 ms | `first-contentful-paint` |
| Cumulative Layout Shift | ≤ 0.1 | `cumulative-layout-shift` |
| Total Blocking Time | ≤ 200 ms | `total-blocking-time` |
| Server response time | ≤ 800 ms | `server-response-time` |
| Accessibility score | ≥ 0.95 | `categories.accessibility` |
| Best-practices score | ≥ 0.90 | `categories.best-practices` |

URLs exercised: `/`, `/discover.html`, `/guide.html`, `/journal.html`,
`/cart.html`, `/sale.html`, `/account-login.html`. Throttling:
`mobileSlow4G` (rtt 150 ms, throughput 1638 kbps, cpu 4× slowdown).

**Skip rule:** Lighthouse skips when the PR title starts with
`docs:`. The bundle check always runs.

## Not enforced by CI — server-side

These ship as tests in the `node --test` suite. A PR that changes
server code runs them in whichever CI job invokes `node --test`
(currently called locally; add to CI when a server-job is wired).

| Contract | Enforced by |
| --- | --- |
| Cache-Control on public vs private HTML (Phase 6) | `server/tests/cacheControlContract.test.js` |
| Cookie-free server invariant (Phase 6) | same file |
| Currency-rate N+1 absent (Phase 2) | `server/tests/currencyRateReuse.test.js` |
| Admin session cache contract (Phase 2) | `server/tests/sessionCacheTtl.test.js` |
| Image downscaler + WebP sibling (Phase 3) | `server/tests/imageDownscale.test.js` |
| Transparent WebP content negotiation (Phase 3) | `server/tests/serveModernImage.test.js` |
| Storefront asset hints (Phase 4) | `server/tests/storefrontAssetHints.test.js` |
| Perf rate-limit bypass (Phase 7) | `server/tests/perfBypass.test.js` |
| RUM ingest validation (Phase 8) | `server/tests/rumIngest.test.js` |

## Weekly drift check

Workflow: `.github/workflows/perf-weekly.yml`
Trigger: cron `0 2 * * 0` (Sunday 02:00 UTC / 04:00 SAST).
**Non-blocking.** Uploads the Lighthouse report as a 90-day artefact.

Use this as a canary: week-over-week regressions show before a
customer reports them.

## Field data

Workflow: always-on once Phase 8 deploys.

- Source: `js/rum.js` (sampled 25 % of storefront visitors).
- Storage: `perf_rum_samples` Postgres table (PII-free by schema).
- Retention: 30 days, swept by `runRetentionSweep`.
- Dashboard: TBD in a follow-up PR; query directly for now:

```sql
SELECT metric, percentile_cont(0.75) WITHIN GROUP (ORDER BY value) AS p75
FROM perf_rum_samples
WHERE created_at > now() - interval '7 days'
GROUP BY metric;
```

## How to react when a budget breaks

See `docs/perf/RUNBOOK.md`.

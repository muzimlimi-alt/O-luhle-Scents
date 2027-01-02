# Perf runbook — maintainer's 1-pager

When CI marks your PR red on a perf check, read this first.

## Reading the CI output

Workflow: **Perf budgets** (`.github/workflows/perf-ci.yml`).

The workflow has two jobs. You can fail one and pass the other.

### Job: Admin SPA bundle budget

Fails when a chunk exceeds its budget. The output includes, in order:

1. One line per asset, `ok` or `FAIL`, with the gzip size.
2. The top-10 chunks by gzip size (always — surfaces silent growth).

If you see `FAIL`:

- **New dep landed on the main entry?** Check whether it belongs in a
  lazy route and split it.
- **A lazy chunk crossed 80 KB?** Look for an accidental eager import
  into it (a shared util that dragged in a vendor chunk). Check
  `admin-dashboard/vite.config.js` / imports graph.
- **Budget is genuinely too tight?** Open a follow-up PR that raises
  it in `scripts/perf-bundle-check.sh` WITH a reasoned note in the PR
  description and a link to the chunk growth. Do not raise silently.

### Job: Lighthouse CI (mobile)

Fails when any assertion in `.lighthouserc.cjs` fails at median of 3
runs. The CI log shows each failing assertion with the actual vs
budget values. On failure, a `lighthouse-reports` artefact is
uploaded — download it from the GitHub Actions run page to read the
full waterfall.

Common failure modes and the fix order:

| Budget | Likely cause | First thing to try |
| --- | --- | --- |
| LCP | Hero image too slow / not preloaded / over-sized | Check `<link rel="preload">`, run the Phase-3 variant generator, confirm WebP is being served by the middleware |
| FCP | Render-blocking JS or CSS | `node scripts/perf-phase4-verify.mjs` — checks `defer` on every `<script src="js/*">` and the font loading pattern |
| CLS | Missing `width`/`height` on new `<img>` | Add them. Check the hero element in particular |
| TBT | New synchronous work on main thread | Profile with Chrome DevTools coverage tab |
| server-response-time | Cold origin + no CDN cache | Verify the Cloudflare rule from `docs/perf/cloudflare-cache-rules.md` is applied |
| accessibility | New page without labels / contrast | Chrome DevTools → Lighthouse → inspect the specific rule |

## One-off exemption

Sometimes a legitimate regression ships — a new page that's
necessarily heavier than the budget, or a vendor update that can't
be split. Procedure:

1. **In the PR description**, justify the exemption: what moved,
   why, and what the new number is.
2. **Raise the budget** in the enforcer file:
   - Bundle: `scripts/perf-bundle-check.sh` `INITIAL_BUDGET_KB` /
     `CHUNK_BUDGET_KB`, or add a per-file override if only one file
     needs headroom.
   - Lighthouse: `.lighthouserc.cjs` `assertions` entry, keyed by
     the URL pattern.
3. **Also raise the target in `docs/perf/budgets.md`** with the
   date and the PR number — the doc is the source of truth; CI
   just enforces it.
4. Land the PR. Do NOT `|| true` in CI to "temporarily" suppress a
   failing check — exemptions are always explicit budget
   adjustments, never invisible skips.

## Field data — RUM

Storefront emits Core Web Vitals to `POST /api/_perf/rum`. Query
`perf_rum_samples` directly until the admin dashboard card lands:

```sql
-- p75 LCP over the last 7 days, per page
SELECT path, percentile_cont(0.75) WITHIN GROUP (ORDER BY value) AS p75_lcp
FROM perf_rum_samples
WHERE metric = 'LCP' AND created_at > now() - interval '7 days'
GROUP BY path
ORDER BY p75_lcp DESC;
```

Mismatch between lab (Lighthouse) and field (RUM) is normal —
Lighthouse throttles a single URL on a controlled network; RUM is
real users on real networks. Trust RUM for "is this actually slow
in production" and Lighthouse for "did a PR regress something."

## Weekly drift alert

Workflow: **Perf weekly Lighthouse** (`.github/workflows/perf-weekly.yml`).
Runs Sunday 02:00 UTC / 04:00 SAST, uploads the report as a 90-day
artefact. **Non-blocking** — if it fails, no one is paged, but the
artefact is there to compare to last week's.

Quick weekly habit: on Monday morning, open the latest weekly run
and scan the summary. A gradual LCP drift week-over-week is the
signal to spin up a follow-up PR — catching it here avoids a
stampede of "the site feels slow" tickets later.

## What's enforced, concisely

| Check | Where | Blocks PR? | How to see it |
| --- | --- | --- | --- |
| Admin bundle size | `scripts/perf-bundle-check.sh` | yes | CI log |
| Lighthouse mobile CWV | `.lighthouserc.cjs` | yes (non-`docs:` PRs) | CI log + artefact |
| Cache-Control contract | `server/tests/cacheControlContract.test.js` | yes (if server tests run in CI) | `node --test` |
| Cookie-free invariant | same | yes | same |
| Weekly drift | `.github/workflows/perf-weekly.yml` | no — alert only | artefact from scheduled run |
| Field data | `js/rum.js` → `perf_rum_samples` | no — data only | SQL |

## Contacts

The codex perf programme (`docs/perf/codex-autonomous-prompt.md`)
is the source of truth for budget rationale. The per-phase reports
under `docs/perf/reports/` explain what each budget is costing and
why.

# Phase 7 — Load testing and capacity

**Date:** 2027-01-02
**Branch:** `perf/phase-7-load-testing`
**Base commit:** `f6a6082` (Phase 6 squash-merge)
**Branch commit:** TBD

## Context

Phase 7 of `docs/perf/codex-autonomous-prompt.md`. Produce the k6
customer-journey script, the runbook policy, and the rate-limiter
bypass needed to actually run it. Execute a **local sanity check**
to populate the initial numbers; the full 50 + 200 VU k6 run
remains gated on the user's written OK and a non-prod target per
the codex rule.

## What this phase ships

| File | Purpose |
| --- | --- |
| `tests/perf/storefront-journey.k6.js` | 50-VU hold + 200-VU spike, home → discover → catalogue → product → preview. Stops before payment init. |
| `scripts/perf-phase7-sanity.mjs` | Node-built sanity runner (refuses non-localhost). Not a replacement for k6; verifies the server survives concurrency and gives an initial p95 per endpoint. |
| `docs/perf/k6-runbook.md` | Policy (never prod without written OK), install/run/watch steps, threshold budgets, rollback. |
| `server/src/middleware/rateLimit.js` | F7.1 — `PERF_BYPASS_TOKEN` env var + `x-perf-bypass` header skips the cart/order limiters. Inert if the env var is unset. |
| `server/tests/perfBypass.test.js` | 4 tests: no-env inert, matching header skips, wrong header still fires, no header still fires. |

## F7.1 — Rate limiters were silently failing the load test

**Where:** `server/src/middleware/rateLimit.js` — `cartLimiter` caps
at 60 requests per IP per minute. At 20 VUs from one origin, 3 calls
per VU succeed before the rest of the minute returns 429.

**First sanity run (no bypass):** 16.61 % error rate at 20 VUs ×
20 s, **83 % of preview calls returned 429** — the limiter, not an
actual load problem.

**Fix:** a `perfBypass(req)` skip hook on `cartLimiter` and
`orderCreationLimiter`. When `PERF_BYPASS_TOKEN` is set in the
server's environment AND the request carries an `x-perf-bypass`
header whose value equals that token, the limiter is skipped.

Safety: the check fails closed when the env var is unset (a common
misconfiguration mode) — even an attacker setting any header value
gets rate-limited as before. Verified by 4 tests in
`server/tests/perfBypass.test.js`.

**Second sanity run (with bypass):** 0.00 % error rate. Every one
of 1 670 requests returned 200.

## Sanity run — initial numbers

Local Windows laptop, PORT=3013, Node 24, Prisma → Neon (dev DB).
20 VUs × 20 s. These are NOT the full k6 profile (50 VUs × 5 min +
200 VUs × 2 min spike); see the "Next step" section.

```
wall time               : 20.9s
requests (all endpoints): 1670
error rate              : 0.00%
throughput              : 80.1 req/s

  endpoint      count    err    p50    p95    p99    max
  ------------ ------ ------ ------ ------ ------ ------
  home            334      0    140    795    834    842
  discover        334      0    160    261    295    366
  catalogue       334      0    219    563    677    772
  product         334      0    179    273    305    335
  preview         334      0    200    271    321    344
```

## Findings surfaced by the sanity run

Two budgets from `docs/perf/budgets.md` are **exceeded at 20 VUs
from a single origin** (laptop → local Neon). The next-phase work
below lists what to investigate. The full k6 run against a proper
test target will either confirm these or show them as artefacts of
the laptop's single CPU core under concurrent HTML parsing.

### F7.2 — `GET /` p95 = 795 ms (budget: 500 ms)

The homepage render does more than serve the static template:

- `applySiteIcon(rewriteOrigin(template), await getSiteIconUrl())` —
  one DB query for the site-icon setting.
- `removeJsonLd(html, ...)` + `applyHead(html, {...})` — regex
  manipulation of the full index.html body on every request.
- `await socialProfileUrls()` — another DB query.
- `ld.organization(...)` + `ld.website()` — JSON.stringify of the
  schema.org payloads.

At 20 concurrent VUs the p95 is 795 ms; at 1 VU the deployed
response was 400–560 ms. Under load, both DB queries and all the
sync string work on the main thread compound.

Candidate fixes (Phase 8 territory):
- In-memory cache of the homepage's rendered HTML for 60 s. Since
  it has no personalisation, a singleton cache by URL is trivially
  safe. With Phase 6 `s-maxage=300` already live, this is largely
  redundant once Cloudflare starts caching; but a 60 s
  origin-side cache also stops a Cache MISS stampede from turning
  into 20 concurrent renders.

### F7.3 — `GET /api/products?limit=12` p95 = 563 ms (budget: 300 ms)

The Phase-2 currency-rate N+1 fix removed 59 of 60 DB queries;
what remains is one `product.findMany` with deep includes
(`variants + inventory + attributeValues + definition + media`)
plus `applyDerivedStock` plus `enrichProductsWithBadges`. At 20
VUs, the Prisma connection pool default (`connection_limit=10`
on Neon free tier via Prisma's formula) becomes the bottleneck:
20 VUs → some queueing for a pool slot.

Candidate fixes (Phase 8):
- Bump `connection_limit` via `DATABASE_URL`: `?connection_limit=25`
  at minimum for Neon Pro; with free tier we're near the ceiling
  at 10.
- Memoise `applyDerivedStock` / `enrichProductsWithBadges` inputs
  for 30 s.
- Reduce the include depth — `media.media` full payload isn't
  needed by the listing.

## Not in scope (this PR)

- **Running the full 50 + 200 VU k6 profile** — needs k6 installed,
  a non-prod target, and the user's explicit OK per the codex rule.
  The runbook describes the one-command path when those three are
  aligned.
- Implementing F7.2 and F7.3 fixes above — they are the findings
  Phase 7 is meant to surface. Phase 8 lands the lock-in (CI,
  RUM); concrete fixes fall into "Phase 5 / Phase 2 follow-ups"
  and should ship as focused PRs with before/after sanity runs.

## Next step after merge

1. **Operator:** install k6 per the runbook and run against a
   non-prod target (local or a Render Preview Environment):
   ```bash
   PERF_BYPASS_TOKEN=... k6 run tests/perf/storefront-journey.k6.js
   ```
2. **Paste the result** into a follow-up `perf-<date>-phase-7-k6.md`
   report. If thresholds fail, the codex prompt's order is:
   pool sizing → event-loop blockers → Neon tier.
3. **Proceed to Phase 8** (CI lock-in + RUM) regardless of whether
   F7.2/F7.3 ship first — they are independent concerns.

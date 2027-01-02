# k6 load-test runbook

The script is `tests/perf/storefront-journey.k6.js`. This doc is the
safety policy + operational steps.

## Safety first

**Do NOT run against the production Render URL without the user's
explicit, written OK in the chat.** The codex prompt for this project
(`docs/perf/codex-autonomous-prompt.md`, Phase 7) is explicit.

The script enforces a `SAFETY` env gate: a non-localhost `BASE_URL`
refuses to run unless `SAFETY=explicit` is also set. That stops a
paste-mistake but does not replace a conversation.

## Install k6

Windows (the machine this runbook was last verified on):

```powershell
winget install k6 --source winget
# or, via chocolatey
choco install k6
```

macOS / Linux:

```bash
brew install k6
# or follow https://grafana.com/docs/k6/latest/set-up/install-k6/
```

Verify:

```bash
k6 version   # k6 v0.4x or newer
```

## Prepare the target

### Local (the default — always safe)

In one terminal:

```bash
cd server && npm run dev
# Listens on http://127.0.0.1:3000
```

Seed the dev DB at least once so the catalogue isn't empty — the k6
script picks a product id from `/api/products` and skips the rest of
the iteration if the list is empty.

### Staging (requires a deploy that isn't prod)

Render doesn't offer a staging tier on the current plan; the
realistic path is either

- spin up a short-lived Preview Environment (Render → "Preview
  Environments" on a PR), or
- run against a laptop-local pg_dump clone of the dev DB and a
  local server, as described above.

### Production (forbidden by default)

If — and only if — the user has written "OK to run against production
at <time>" in the chat:

1. Agree a low-traffic window (e.g. 02:00 SAST).
2. Cap load to 50 VUs for 2 min max (not the spike profile).
3. Watch Render metrics and Neon metrics live during the run.
4. Be ready to Ctrl-C.

The spike profile (200 VUs) is never run against production
regardless of consent.

## Run it

Local:

```bash
k6 run tests/perf/storefront-journey.k6.js
```

A different host, with the safety gate:

```bash
BASE_URL=http://preview-abc.render.com SAFETY=explicit k6 run tests/perf/storefront-journey.k6.js
```

## What to watch live

During the 5-min hold and 2-min spike, keep two dashboards open:

- **Render service metrics** (Dashboard → service → Metrics tab):
  - CPU utilisation (budget: < 70% average at 50 VUs)
  - Memory RSS (budget: < 400 MB steady on Starter)
  - Request rate + p95 latency
- **Neon metrics** (Neon console → project → Monitoring):
  - Active connections (budget: well under the plan limit)
  - CPU (budget: < 70% average)
- **Our Phase-1 `/api/_perf/stats`** (admin-only): event-loop lag
  p99 (budget: < 50 ms under load).

## Thresholds and exit criteria

Defined in the script itself against `docs/perf/budgets.md`:

| Metric | Budget |
| --- | --- |
| `http_req_duration{page:home}` p95 | < 500 ms |
| `http_req_duration{page:discover}` p95 | < 500 ms |
| `http_req_duration{api:catalogue}` p95 | < 300 ms |
| `http_req_duration{api:product}` p95 | < 300 ms |
| `http_req_duration{api:preview}` p95 | < 500 ms |
| `journey_duration_ms` p95 | < 3000 ms |
| `http_req_failed` rate | < 1 % |

If any threshold fails at 50 VUs, fix in order per the codex prompt:

1. **Pool sizing** — Prisma connection pool default is 2× CPU cores;
   raise it via `?connection_limit=<N>` in `DATABASE_URL` or via
   the Prisma Client `datasources` config.
2. **Event-loop blockers** — watch `/api/_perf/stats.event_loop_lag_ms.p99`.
   If > 50 ms, profile what's blocking (sync work, big JSON stringify).
3. **Neon tier** — if both above are clean and `http_req_duration`
   is Neon-bound, upgrade the Neon compute tier.

## After the run

Two artefacts are produced in the repo:

- `docs/perf/reports/k6-latest.json` — the raw summary for CI.
- A short line in the Phase 7 report
  (`docs/perf/reports/perf-2027-01-02-phase-7-loadtest.md`) with
  date, profile, p95 numbers, and any threshold breaches.

Commit both, even on a failing run — the failing numbers are what
justifies the next phase's capacity work.

## Rollback / kill switch

- Ctrl-C the k6 process.
- If the server or DB is in a bad state after the run:
  - Restart the server (`npm run dev` terminal: Ctrl-C and rerun).
  - Check Neon connections: `SELECT count(*) FROM pg_stat_activity;`
    If connections leaked, Neon will auto-recycle within a minute.
- The script never writes real orders, so there is no e-commerce
  cleanup. `/api/orders/preview` is read-only price math.

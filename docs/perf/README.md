# Performance engineering — TOCA

This folder holds TOCA's performance engineering programme: the master prompt
an autonomous coding agent is run against, the budgets it defends, and the
measurement reports it produces.

| File | Purpose |
|---|---|
| [`codex-autonomous-prompt.md`](./codex-autonomous-prompt.md) | Drop-in prompt for an autonomous coding agent (Codex, Claude Code, Cursor Composer in agent mode). Self-contained: paste it as the opening message of an agent session. |
| [`budgets.md`](./budgets.md) | Performance budgets the agent must defend (LCP, INP, CLS, TTFB, bundle sizes, API p95). Also enforced by Lighthouse CI config once wired. |
| `reports/perf-YYYY-MM-DD.md` | One short report per intervention: baseline numbers, hypothesis, change, re-measurement, next bottleneck. Older history lives in [`../PERFORMANCE.md`](../PERFORMANCE.md). |

See also [`../PERFORMANCE.md`](../PERFORMANCE.md) for the 2026-12-29 baseline
(compression, cache-control, image downscaling). That doc is the starting
point; new work builds on it, it does not repeat it.

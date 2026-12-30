# TOCA performance budgets

Numbers are the agent's **ceilings** — a change that breaks any of them is
rejected regardless of how the other numbers look. They are evaluated at the
**p75 of real-user visits**, separately for mobile and desktop, where
real-user measurement is available; otherwise at the same percentile of a
scripted run over the same URLs on a throttled profile (see
`codex-autonomous-prompt.md`).

## Core Web Vitals (storefront, public pages)

| Metric | Budget (mobile p75) | Budget (desktop p75) |
|---|---|---|
| LCP | ≤ 2.5 s | ≤ 2.0 s |
| INP | ≤ 200 ms | ≤ 150 ms |
| CLS | ≤ 0.1 | ≤ 0.1 |
| TTFB | ≤ 800 ms | ≤ 500 ms |
| FCP | ≤ 1.8 s | ≤ 1.2 s |

Covered URLs, at minimum:

- `/` (home)
- `/discover.html`
- `/guide.html`
- `/journal.html`
- `/journal-article.html?slug=<a real one>`
- `/product-detail.html?slug=<a real one>`
- `/cart.html`
- `/checkout.html`
- `/sale.html`
- `/account-login.html`

## Bundle sizes (post-build, gzip; brotli ~15 % smaller)

| Surface | Budget |
|---|---|
| Storefront HTML per page (compressed) | ≤ 40 KB |
| Storefront JS per page (compressed) | ≤ 120 KB |
| Storefront CSS per page (compressed) | ≤ 60 KB |
| Admin SPA initial JS (compressed) | ≤ 250 KB |
| Admin SPA per lazy route chunk (compressed) | ≤ 80 KB |
| Any single image delivered on first paint | ≤ 150 KB |

## Backend

| Metric | Budget |
|---|---|
| `/api/health` p95 | ≤ 50 ms |
| Public catalogue endpoint p95 | ≤ 300 ms |
| Product-detail endpoint p95 | ≤ 400 ms |
| Cart recalculation p95 | ≤ 400 ms |
| Checkout payment init p95 | ≤ 1200 ms (external) |
| Admin dashboard metrics p95 | ≤ 1500 ms |
| Prisma query p95 (any single query) | ≤ 150 ms |
| N+1 queries per request | **0 — hard rule** |

## Guardrail budgets (never relax)

- **Zero** personalised responses (cart, account, admin, prices tied to a
  logged-in customer) land in a shared cache.
- **Zero** source maps served for storefront JS in production.
- **Zero** console errors on the covered URLs.
- Lighthouse Accessibility score ≥ 95 on every covered URL (a fast page that
  is less accessible than before is rejected).
- Lighthouse Best Practices score ≥ 90.
- Admin SPA MUST NOT be served under a path cacheable by a public CDN rule
  that does not vary on auth.

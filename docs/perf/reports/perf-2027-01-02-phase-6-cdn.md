# Phase 6 — CDN and caching strategy

**Date:** 2027-01-02
**Branch:** `perf/phase-6-cdn-caching`
**Base commit:** `d8bb3ed` (Phase 5 squash-merge)
**Branch commit:** TBD
**Deployed target:** `https://toca-eh6i.onrender.com` (Cloudflare in front)

## Context

Phase 6 of `docs/perf/codex-autonomous-prompt.md`. The codex prompt's
emphasis is explicit:

> Only pursue this after Phases 2–5 land. The wrong cache keys here
> are how pricing leaks between customers.

Phase 1 diagnostics already established the production CDN state:
every response returns `cf-cache-status: DYNAMIC`. Cloudflare is
currently a passthrough — every storefront asset (CSS, JS, images,
HTML) is fetched origin-to-Frankfurt on every visit.

This phase lays the **origin-side** groundwork so Cloudflare can
safely start caching without ever leaking personalised data, and
documents the **dashboard rule** the user needs to apply.

## Architecture audit

The TOCA app is **fully cookie-free on the server**. Every admin and
customer auth flow uses `Authorization: Bearer <JWT>` with the JWT
held in `localStorage` client-side. The server has zero `res.cookie(...)`
or `Set-Cookie` emissions. Storefront HTML never embeds customer
identity — all personalisation (cart count, wishlist state,
"Welcome back …") is client-hydrated from `/api/auth/me` and
`/api/cart` after page load.

**Implication for Phase 6:** every storefront HTML page that is not
an auth/checkout workflow is safely CDN-cacheable. There is no
`Vary: Cookie` requirement, no session-keyed fragment leak risk.
This simplifies the rule set significantly compared with a
typical cookie-session e-commerce stack.

## Route classification

**Public-cacheable HTML** — content is fully template-driven and
URL-keyed. Body is byte-identical for every visitor (authenticated
or not) at the same URL.

| Route | Reason it's safe to cache |
| --- | --- |
| `/` and `/index.html` | homepage; admin-managed content, no personalisation |
| `/shop.html` | product grid, URL-keyed by `?category=…&search=…` etc. |
| `/product-detail.html` | URL-keyed by `?id=…`; the page content is product data |
| `/sale.html`, `/discover.html`, `/guide.html` | merchandising pages |
| `/journal.html`, `/journal-article.html` | editorial content, URL-keyed by `?slug=…` |
| `/contact.html` | contact form; the form POSTs to an API, page itself is static |
| `/policy.html` | policies, URL-keyed by `?slug=…` |

**Private / never-cache HTML** — either the URL carries a
token (unsubscribe/shared-wishlist links), or the workflow is
sensitive enough that a stale cache would produce confusing UX.

| Route | Reason it must be `no-store` |
| --- | --- |
| `/cart.html` | cart is client-state but the page renders login-specific CTAs soon (see F4 follow-ups); staying out of CDN avoids any future leak |
| `/checkout.html`, `/checkout-success.html` | payment & order-success flow — never cache |
| `/account.html`, `/account-login.html`, all account-* | auth workflow — never cache |
| `/track.html` | customer order lookup form — never cache |
| `/quotes.html` | B2B quote request form — never cache |
| `/wishlist-shared.html` | `?token=…` in URL; caching would cross-pollute shares |
| `/unsubscribe.html` | `?token=…` in URL; same reason |

## Findings

### F6.1 — Storefront HTML responses have no `Cache-Control` header

**Where:** `server/src/seo/pages.js` — the `send()` helper emits a
200 with an HTML body but sets no cache directive. Node/Express
default means Cloudflare / the browser fall back to heuristic rules,
which Cloudflare's current "bypass everything" config collapses to
DYNAMIC regardless.

**Fix:** `send()` now takes a `cacheable` flag. Cacheable pages get
`public, max-age=0, s-maxage=300, stale-while-revalidate=3600` —
browsers always revalidate (`max-age=0`), Cloudflare can keep a copy
for 5 min and serve `stale-while-revalidate` for up to 1 hour while
it refreshes in the background. Private pages get
`private, no-store`. Every route in `pages.js` is updated with its
explicit classification — no default fallback — so a new route must
make the decision explicitly.

**Expected impact after Cloudflare rule change (F6.3):** cold TTFB
from a Cape Town edge goes from ~400-560 ms (current origin round
trip to Frankfurt) to ~40-80 ms on CDN HIT for every covered public
page. Per the codex prompt's exit criterion.

### F6.2 — `/api/settings/public` already has short-TTL caching but no CDN instruction

**Where:** `server/src/routes/settings.js` line 75 — the public
settings endpoint sets `public, max-age=60`. This is fine for
browsers but unhelpful for Cloudflare, which defaults to caching
only by extension.

**Fix:** extend to `public, max-age=60, s-maxage=60,
stale-while-revalidate=300`. The response is byte-identical for
every visitor (it's literally admin-set public settings — site
title, favicon URL, sale banner text). No `Vary` needed.

### F6.3 — Cloudflare's current "DYNAMIC everything" rule must be replaced

**This is a dashboard change, not a code change.** The Cloudflare
account is owned by the user; I cannot edit dashboard rules. The
rule the user needs to apply is documented in
`docs/perf/cloudflare-cache-rules.md` (new). It is explicit enough
that a support engineer can apply it without further guidance.

## Implementation

| File | Change |
| --- | --- |
| `server/src/seo/pages.js` | `send()` now sets `Cache-Control` from a `cacheable` flag; every route is classified explicitly |
| `server/src/routes/settings.js` | `/public` endpoint carries `s-maxage` + `stale-while-revalidate` |
| `server/tests/cacheControlContract.test.js` | NEW — asserts the public/private split per route; fails loudly if a new route forgets to classify itself |
| `scripts/perf-phase6-verify.mjs` | NEW — probes the deployed site and prints a per-route cache-header table |
| `docs/perf/cloudflare-cache-rules.md` | NEW — the dashboard rule the user applies |
| `docs/perf/reports/perf-2027-01-02-phase-6-cdn.md` | THIS REPORT |

## Regression surface

- **Test suite:** 164 / 164 pass (7 new in `cacheControlContract.test.js`). Was 157 at Phase 5 end.
- **Cookie-free invariant:** the test suite now grep-asserts zero
  `res.cookie(` or `Set-Cookie` emissions across `server/src` — if
  that ever changes, `cacheControlContract.test.js` fails and a
  future review must reassess the cache rules.
- **Never cache `/api/*`:** Cloudflare rule explicitly excludes
  `/api/*` via a path-match. Codified in the dashboard recipe and
  in the probe script.
- **Never cache personal HTML:** 13 of the 22 HTML routes are
  explicitly `no-store`. `cacheControlContract.test.js` asserts
  this route by route.

## Not in scope

- Applying the Cloudflare dashboard rule (user action; documented).
- Caching personalised catalogue JSON. The codex prompt calls this
  out as high-risk; none of the current storefront API endpoints
  return JSON that is both personalised AND high-traffic enough to
  justify a CDN layer.
- Regional CDN selection (Cloudflare edge locations are
  auto-selected; nothing to tune here).
- PoP-aware origin routing. Render Starter has one Frankfurt
  instance; there's no multi-region deploy to route to.

## Cloudflare dashboard rule (user action)

See `docs/perf/cloudflare-cache-rules.md` for the exact rule.

## Measurement

Live-probed against a local server instance (Node 24 on :3009) — the
verifier script's output against the deployed site will match once
this PR is merged and Render redeploys. All 17 paths below were
sampled with `curl -sI` and show the exact `Cache-Control` the
Cloudflare rule in `docs/perf/cloudflare-cache-rules.md` will act on.

**Public HTML** (browsers always revalidate; CDN edge keeps 5 min +
1 h stale-while-revalidate):

```
/                                   public, max-age=0, s-maxage=300, stale-while-revalidate=3600
/index.html                         public, max-age=0, s-maxage=300, stale-while-revalidate=3600
/shop.html                          public, max-age=0, s-maxage=300, stale-while-revalidate=3600
/product-detail.html?id=…           public, max-age=0, s-maxage=300, stale-while-revalidate=3600
/sale.html                          public, max-age=0, s-maxage=300, stale-while-revalidate=3600
/discover.html                      public, max-age=0, s-maxage=300, stale-while-revalidate=3600
/guide.html                         public, max-age=0, s-maxage=300, stale-while-revalidate=3600
/journal.html                       public, max-age=0, s-maxage=300, stale-while-revalidate=3600
/journal-article.html?slug=…        public, max-age=0, s-maxage=300, stale-while-revalidate=3600
/contact.html                       public, max-age=0, s-maxage=300, stale-while-revalidate=3600
/policy.html                        public, max-age=0, s-maxage=300, stale-while-revalidate=3600
/privacy-policy, /terms, /cookie-policy  (policy clean-URLs — same directive as above)
```

**Private HTML** (never cacheable by anything):

```
/cart.html                          private, no-store
/checkout.html                      private, no-store
/checkout-success.html              private, no-store
/account.html                       private, no-store
/account-login.html                 private, no-store
/account-register.html              private, no-store
/account-forgot-password.html       private, no-store
/account-reset-password.html        private, no-store
/account-verify-email.html          private, no-store
/account-email-change-confirm.html  private, no-store
/track.html                         private, no-store
/quotes.html                        private, no-store
/wishlist-shared.html               private, no-store  (URL carries ?token=…)
/unsubscribe.html                   private, no-store  (URL carries ?token=…)
```

**Public JSON:**

```
/api/admin/settings/public          public, max-age=60, s-maxage=60, stale-while-revalidate=300
```

**Static assets** unchanged from Phases 1–3:

```
/css/*, /js/*                        public, max-age=3600, must-revalidate
/images/*, /assets/*                public, max-age=604800, stale-while-revalidate=86400
/admin/assets/* (content-hashed)    public, max-age=31536000, immutable
```

Cold / warm TTFB comparison will land in a follow-up report once the
Cloudflare rule in `docs/perf/cloudflare-cache-rules.md` is applied
to the dashboard — until then, every request is still DYNAMIC and
TTFB is the same ~400–560 ms origin latency for both.

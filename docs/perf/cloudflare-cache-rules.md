# Cloudflare cache rules — TOCA production

This is the dashboard rule set that pairs with the origin cache
headers landed in Phase 6 (`docs/perf/reports/perf-2027-01-02-phase-6-cdn.md`).

**Account owner action required.** Claude cannot edit the
Cloudflare dashboard.

## Hostnames in scope

- `toca.co.za` (primary)
- `toca-eh6i.onrender.com` (Render internal hostname; usually
  behind the primary — only needed if the account terminates TLS
  for both)

## One rule set, two directions

The TOCA origin (Render) now sets explicit `Cache-Control` headers
on every response. The correct Cloudflare posture is **respect the
origin** — i.e. let origin headers decide cacheability — with two
safety overrides.

### Step 1 — Caching → Configuration

- **Caching Level:** Standard (default).
- **Browser Cache TTL:** Respect Existing Headers.
- **Development Mode:** OFF (if it's on, the cache is bypassed
  even with correct headers).

### Step 2 — Cache Rules (Rules → Cache Rules)

Create **two** rules in this order.

#### Rule 1 — "API never caches" (priority 1)

Applies to any request whose path starts with `/api/` — API
responses must never sit in a shared cache, regardless of what
Cache-Control says (defence in depth).

- **When incoming requests match:**
  - Field: URI Path
  - Operator: starts with
  - Value: `/api/`
- **Then:**
  - Cache eligibility: **Bypass cache**

#### Rule 2 — "Respect origin cache headers" (priority 2)

Default for everything that didn't match Rule 1. Cloudflare reads
the origin `Cache-Control` and acts on it:

- `public, max-age=0, s-maxage=300, stale-while-revalidate=3600`
  → 5 min in edge cache, 1 hour stale-while-revalidate.
- `public, max-age=3600, must-revalidate` (CSS/JS) → 1 hour.
- `public, max-age=604800, stale-while-revalidate=86400` (images)
  → 7 days + 1 day SWR.
- `public, max-age=31536000, immutable` (admin bundle) → 1 year.
- `private, no-store` (cart/checkout/account/track/quotes/etc.) →
  never cached at edge.

- **When incoming requests match:**
  - Field: URI Path
  - Operator: matches regex
  - Value: `.*`
- **Then:**
  - Cache eligibility: **Eligible for cache**
  - Edge TTL: **Use cache-control header**
  - Browser TTL: **Respect origin TTL**

### Step 3 — One switch to verify

After saving the rules, probe any storefront page with:

```bash
curl -sI https://toca.co.za/ | grep -iE "cf-cache-status|cache-control|age"
```

The first cold request shows `cf-cache-status: MISS`. Subsequent
requests within 5 min show `cf-cache-status: HIT` plus an `age`
header counting upward. That's the signal the rules are live.

Never-cache pages always show `cf-cache-status: DYNAMIC`:

```bash
curl -sI https://toca.co.za/checkout.html | grep -iE "cf-cache-status"
# → cf-cache-status: DYNAMIC
```

## What NOT to configure

- **Do not** set a high browser TTL override on the dashboard. The
  origin already sets the right TTL per asset type; overriding it
  risks serving stale admin-uploaded images past the intended
  7-day window without invalidation.
- **Do not** enable "Always Online" for HTML unless the user also
  accepts stale authenticated HTML for a small window — the
  current HTML posture is already set up for 5-min edge +
  1-hour stale-while-revalidate, which is what "Always Online" is
  for, but done properly via origin headers.
- **Do not** add a Page Rule that caches `/api/auth/*` or
  `/api/admin/*`. Ever.
- **Do not** add `Vary: Cookie` on the origin. The app is
  cookie-free and adding that header would defeat the entire
  cache strategy.

## Invalidation

After a deploy that touches storefront HTML, product content, or
admin-uploaded images:

- **Storefront HTML changes:** automatic — the 5-min s-maxage
  window expires on its own; stale-while-revalidate refreshes in
  the background. If a product-page change needs to be visible
  immediately, use the next item.
- **Targeted purge:** Caching → Configuration → Purge Cache → Custom Purge
  → enter the full URL(s) affected.
- **Emergency full purge:** Caching → Configuration → Purge Cache → Purge Everything.
  Safe but expensive — next visit to every page is a cold origin
  round trip.

## Audit / roll-back plan

The rules above are entirely dashboard-driven. To roll back:

- Delete Rule 2 ("Respect origin cache headers"). Traffic falls
  back to the current DYNAMIC-everywhere posture with no code
  change.
- Rule 1 ("API bypass") is safe to leave in place permanently —
  it codifies an invariant the origin already respects.

## Success criteria

Defined in `docs/perf/budgets.md` and
`docs/perf/reports/perf-2027-01-02-phase-6-cdn.md`:

- Covered public URL cold-cache TTFB ≤ 500 ms (per regional probe).
- Covered public URL warm-cache TTFB ≤ 80 ms.
- No personalised data appears in any `cf-cache-status: HIT`
  response. (Verified by the cookie-free invariant and
  `scripts/perf-phase6-verify.mjs`.)

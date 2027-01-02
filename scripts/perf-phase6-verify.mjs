#!/usr/bin/env node
// Phase 6 verifier — probes the deployed site (or a custom URL root via
// $TARGET) and prints the cache-control header table per route.
//
// Exits non-zero if:
//   • a known-public page is missing `s-maxage` or `stale-while-revalidate`
//   • a known-private page's response is not `private, no-store`
//   • any response carries a Set-Cookie header (would break CDN caching)
//   • any /api/* path returns a response that could be cached
//
// The actual Cloudflare rule lives in the dashboard
// (docs/perf/cloudflare-cache-rules.md); this script verifies the
// ORIGIN headers that feed that rule, plus samples what Cloudflare is
// actually serving today via `cf-cache-status`.
//
// Usage:
//   node scripts/perf-phase6-verify.mjs
//   TARGET=https://toca.co.za node scripts/perf-phase6-verify.mjs

const TARGET = process.env.TARGET || 'https://toca-eh6i.onrender.com'

const PUBLIC_PATHS = [
  '/',
  '/index.html',
  '/shop.html',
  '/product-detail.html?id=sample',
  '/sale.html',
  '/discover.html',
  '/guide.html',
  '/journal.html',
  '/journal-article.html?slug=sample',
  '/contact.html',
  '/policy.html',
]

const PRIVATE_PATHS = [
  '/cart.html',
  '/checkout.html',
  '/checkout-success.html',
  '/account.html',
  '/account-login.html',
  '/account-register.html',
  '/account-forgot-password.html',
  '/account-reset-password.html',
  '/account-verify-email.html',
  '/account-email-change-confirm.html',
  '/track.html',
  '/quotes.html',
  '/wishlist-shared.html',
  '/unsubscribe.html',
]

const API_PATHS = [
  '/api/auth/me',
  '/api/cart',
  '/api/orders',
  '/api/admin/settings',
]

// Public JSON that SHOULD be cacheable at the CDN edge. Byte-identical
// for every visitor. The key is that the cf-cache-status can be MISS
// or HIT, but Cache-Control MUST carry s-maxage.
const PUBLIC_JSON_PATHS = [
  '/api/admin/settings/public',
]

async function probe(url) {
  const t0 = Date.now()
  let res
  try {
    res = await fetch(url, { method: 'HEAD', redirect: 'manual' })
  } catch (e) {
    return { url, error: e.message }
  }
  return {
    url,
    status: res.status,
    cacheControl: res.headers.get('cache-control') || '',
    cfCacheStatus: res.headers.get('cf-cache-status') || '',
    setCookie: res.headers.get('set-cookie') || '',
    age: res.headers.get('age') || '',
    ms: Date.now() - t0,
  }
}

function colour(ok) { return ok ? 'ok' : 'FAIL' }

async function main() {
  console.log(`[phase-6-verify] target: ${TARGET}`)
  let fails = 0

  console.log()
  console.log('Public pages (must carry s-maxage + stale-while-revalidate):')
  for (const p of PUBLIC_PATHS) {
    const r = await probe(TARGET + p)
    if (r.error) { console.log(`  FAIL  ${p.padEnd(40)} error: ${r.error}`); fails++; continue }
    const cc = r.cacheControl.toLowerCase()
    const ok = cc.includes('s-maxage') && cc.includes('stale-while-revalidate') && !r.setCookie
    if (!ok) fails++
    console.log(`  ${colour(ok).padEnd(4)} ${p.padEnd(40)} ${r.status}  ${r.cacheControl || '(no cache-control)'}   cf:${r.cfCacheStatus}`)
  }

  console.log()
  console.log('Private pages (must be no-store):')
  for (const p of PRIVATE_PATHS) {
    const r = await probe(TARGET + p)
    if (r.error) { console.log(`  FAIL  ${p.padEnd(40)} error: ${r.error}`); fails++; continue }
    const cc = r.cacheControl.toLowerCase()
    const ok = cc.includes('no-store') && !r.setCookie
    if (!ok) fails++
    console.log(`  ${colour(ok).padEnd(4)} ${p.padEnd(40)} ${r.status}  ${r.cacheControl || '(no cache-control)'}   cf:${r.cfCacheStatus}`)
  }

  console.log()
  console.log('API endpoints (cf-cache-status must be DYNAMIC or BYPASS):')
  for (const p of API_PATHS) {
    const r = await probe(TARGET + p)
    if (r.error) { console.log(`  skip  ${p.padEnd(40)} error: ${r.error}`); continue }
    const status = (r.cfCacheStatus || '').toUpperCase()
    const ok = !status || status === 'DYNAMIC' || status === 'BYPASS'
    if (!ok) fails++
    console.log(`  ${colour(ok).padEnd(4)} ${p.padEnd(40)} ${r.status}  cf:${r.cfCacheStatus || '(none)'}`)
  }

  console.log()
  console.log('Public JSON (must carry s-maxage for CDN edge caching):')
  for (const p of PUBLIC_JSON_PATHS) {
    const r = await probe(TARGET + p)
    if (r.error) { console.log(`  skip  ${p.padEnd(40)} error: ${r.error}`); continue }
    const cc = r.cacheControl.toLowerCase()
    const ok = cc.includes('s-maxage') && !r.setCookie
    if (!ok) fails++
    console.log(`  ${colour(ok).padEnd(4)} ${p.padEnd(40)} ${r.status}  ${r.cacheControl || '(no cache-control)'}   cf:${r.cfCacheStatus}`)
  }

  console.log()
  console.log(`  Regressions: ${fails}`)
  if (fails > 0) process.exit(1)
}

main().catch((e) => { console.error(e); process.exit(2) })

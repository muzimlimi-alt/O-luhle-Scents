// Phase 6 F6.1 — the public/private HTML split and the cookie-free
// invariant that makes CDN caching safe.
//
// These tests codify the cache-control contract directly:
//   • Public pages must be classified in PUBLIC_CACHEABLE_HTML_PATHS.
//   • A page NOT in that list must be served `private, no-store`.
//   • The classifier covers every PLAIN_PAGES route + the named
//     render() routes + clean-URL policy pages.
//   • The server codebase must never set a cookie or emit
//     Set-Cookie. If it does, the CDN posture becomes unsafe and
//     this test fails loudly.
//
// No live network traffic — the classification is read directly from
// the module, and the cookie-free invariant is a grep over the
// server source.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import url from 'node:url'
import {
  PUBLIC_CACHEABLE_HTML_PATHS,
  PLAIN_PAGES,
  isCacheableHtmlPath,
} from '../src/seo/pages.js'

const __dirname = path.dirname(url.fileURLToPath(import.meta.url))
const SERVER_SRC = path.resolve(__dirname, '..', 'src')

async function walkJsFiles(dir) {
  const out = []
  for (const e of await fs.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) out.push(...await walkJsFiles(full))
    else if (e.isFile() && e.name.endsWith('.js')) out.push(full)
  }
  return out
}

describe('Phase 6 — CDN cache-control contract', () => {
  // The set that Phase 6 commits to. If someone adds a page to it, they
  // own verifying that the body is byte-identical for every visitor.
  test('PUBLIC_CACHEABLE_HTML_PATHS lists exactly the pages we mean', () => {
    assert.deepEqual([...PUBLIC_CACHEABLE_HTML_PATHS].sort(), [
      '/',
      '/contact.html',
      '/discover.html',
      '/guide.html',
      '/index.html',
      '/journal-article.html',
      '/journal.html',
      '/policy.html',
      '/product-detail.html',
      '/sale.html',
      '/shop.html',
    ])
  })

  // Every PLAIN_PAGE must have a decision — either it's in the
  // cacheable list, or it's explicitly one of the known-private set.
  // This stops a future PR from adding a page to PLAIN_PAGES that then
  // inherits the private default by accident when the author meant it
  // to be public.
  test('every PLAIN_PAGES entry is classified public or private — no surprises', () => {
    const KNOWN_PRIVATE = new Set([
      'cart.html', 'checkout.html', 'checkout-success.html', 'track.html',
      'quotes.html', 'wishlist-shared.html', 'unsubscribe.html',
      'account.html', 'account-login.html', 'account-register.html',
      'account-forgot-password.html', 'account-reset-password.html',
      'account-email-change-confirm.html', 'account-verify-email.html',
    ])
    const unclassified = []
    for (const page of PLAIN_PAGES) {
      const pathname = '/' + page
      const cacheable = isCacheableHtmlPath(pathname)
      if (cacheable) continue
      if (KNOWN_PRIVATE.has(page)) continue
      unclassified.push(page)
    }
    assert.deepEqual(unclassified, [], `unclassified PLAIN_PAGES — decide each explicitly`)
  })

  test('isCacheableHtmlPath(known-private) is false for every private page', () => {
    for (const page of [
      'cart.html', 'checkout.html', 'account.html', 'account-login.html',
      'account-register.html', 'track.html', 'quotes.html', 'wishlist-shared.html',
      'unsubscribe.html',
    ]) {
      assert.equal(isCacheableHtmlPath('/' + page), false, `/${page} must not be CDN-cacheable`)
    }
  })

  test('isCacheableHtmlPath(known-public) is true for every public page', () => {
    for (const p of PUBLIC_CACHEABLE_HTML_PATHS) {
      assert.equal(isCacheableHtmlPath(p), true)
    }
  })

  test('policy clean-URLs are classified public', async () => {
    const { POLICY_SLUGS } = await import('../src/seo/sitemap.js')
    for (const slug of POLICY_SLUGS) {
      assert.equal(isCacheableHtmlPath('/' + slug), true, `/${slug} (policy clean URL) must be cacheable`)
    }
  })

  test('isCacheableHtmlPath fails closed on unknown / garbage input', () => {
    assert.equal(isCacheableHtmlPath(''), false)
    assert.equal(isCacheableHtmlPath(null), false)
    assert.equal(isCacheableHtmlPath(undefined), false)
    assert.equal(isCacheableHtmlPath('/some-new-future-page.html'), false)
    assert.equal(isCacheableHtmlPath('/../etc/passwd'), false)
  })
})

describe('Phase 6 — cookie-free server invariant', () => {
  test('no res.cookie() or Set-Cookie emissions anywhere under server/src', async () => {
    const files = await walkJsFiles(SERVER_SRC)
    const offenders = []
    // Patterns we really want to catch: calls to Express's cookie API.
    // We ignore test fixtures and node_modules because walkJsFiles is
    // already scoped to server/src.
    const PAT = /\b(?:res\.cookie\(|Set-Cookie)/
    for (const f of files) {
      const text = await fs.readFile(f, 'utf8')
      if (PAT.test(text)) {
        // Strip comments — the invariant is about *emission*, not
        // documentation that mentions the phrase.
        const stripped = text
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/(?<!:)\/\/[^\n]*/g, '')
        if (PAT.test(stripped)) offenders.push(path.relative(SERVER_SRC, f))
      }
    }
    assert.deepEqual(offenders, [],
      `cookie-free invariant broken — Phase 6 CDN posture assumes no Set-Cookie.
If cookies are legitimately needed, docs/perf/cloudflare-cache-rules.md and
docs/perf/reports/perf-2027-01-02-phase-6-cdn.md must be re-evaluated.`)
  })
})

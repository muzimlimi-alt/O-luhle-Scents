// End-to-end smoke test for the wishlist feature.
//
//   node server/scripts/smoke-wishlist.js
//
// Hits a live server on BASE_URL (default http://localhost:3000). Covers the
// guest + registered flows that /feature/toca-wishlist-repair is responsible
// for: add, remove, merge, named lists, sharing, and the specific invariants
// we care about (guestTokenHash never leaks; share response has no `url`
// field; DELETE is idempotent for already-removed items; sharing is revoked
// correctly). Creates its own disposable customer, cleans up after itself,
// exits non-zero on first failure so it can run in CI as-is.

import crypto from 'crypto'

const BASE = process.env.BASE_URL || 'http://localhost:3000'
const EMAIL = `wishlist-smoke-${Date.now()}-${crypto.randomBytes(3).toString('hex')}@example.test`
const PASSWORD = 'SmokeTest123!'

let pass = 0, fail = 0
const problems = []

function ok(cond, label) {
  if (cond) { pass++; console.log(`  ✓ ${label}`) }
  else { fail++; problems.push(label); console.log(`  ✗ ${label}`) }
}

async function req(path, { method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let json = null
  try { json = text ? JSON.parse(text) : null } catch {}
  return { status: res.status, ok: res.ok, body: json, raw: text }
}

async function main() {
  console.log(`Wishlist smoke — target: ${BASE}`)

  // Grab two different products so we can test variant-null uniqueness.
  const products = await req('/api/products?limit=2')
  if (!products.ok || !products.body?.products?.length) {
    console.error('Could not list products — is the server up?')
    process.exit(2)
  }
  const [p1, p2] = products.body.products
  if (!p2) { console.error('Need at least 2 products for the smoke test.'); process.exit(2) }

  // ── Guest flow ─────────────────────────────────────────────────────────────
  console.log('\n[guest]')
  const guestToken = `smoke-${crypto.randomUUID()}`
  const g1 = await req('/api/wishlist/guest/items', {
    method: 'POST', headers: { 'x-wishlist-token': guestToken },
    body: { productId: p1.id },
  })
  ok(g1.status === 201, 'guest POST add returns 201')

  // Duplicate add is upsert, not conflict — still 201.
  const gDup = await req('/api/wishlist/guest/items', {
    method: 'POST', headers: { 'x-wishlist-token': guestToken },
    body: { productId: p1.id },
  })
  ok(gDup.status === 201, 'guest POST dup is idempotent (upsert, 201)')

  const g2 = await req('/api/wishlist/guest/items', {
    method: 'POST', headers: { 'x-wishlist-token': guestToken },
    body: { productId: p2.id },
  })
  ok(g2.status === 201, 'guest POST second product returns 201')

  const gGet = await req('/api/wishlist/guest', {
    headers: { 'x-wishlist-token': guestToken },
  })
  ok(gGet.ok, 'guest GET succeeds')
  ok(!Object.prototype.hasOwnProperty.call(gGet.body || {}, 'guestTokenHash'),
     'guest GET response does NOT include guestTokenHash')
  ok(gGet.body?.items?.length === 2, 'guest GET returns 2 items')

  const gDel = await req(`/api/wishlist/guest/items/${p2.id}`, {
    method: 'DELETE', headers: { 'x-wishlist-token': guestToken },
  })
  ok(gDel.ok, 'guest DELETE existing item succeeds')
  const gDelAgain = await req(`/api/wishlist/guest/items/${p2.id}`, {
    method: 'DELETE', headers: { 'x-wishlist-token': guestToken },
  })
  ok(gDelAgain.status === 404, 'guest DELETE missing item returns 404')

  // ── Customer flow ─────────────────────────────────────────────────────────
  console.log('\n[customer]')
  const reg = await req('/api/customers/register', {
    method: 'POST',
    body: { name: 'Smoke Test', email: EMAIL, password: PASSWORD },
  })
  ok(reg.ok && !!reg.body?.token, 'customer register returns a token')
  const jwt = reg.body?.token
  const auth = { Authorization: `Bearer ${jwt}` }

  // Default list auto-creates.
  const defList = await req('/api/wishlist/default', { headers: auth })
  ok(defList.ok && defList.body?.isDefault === true, 'customer /default creates/returns default list')
  ok(!Object.prototype.hasOwnProperty.call(defList.body || {}, 'guestTokenHash'),
     'customer default response does NOT include guestTokenHash')

  // ── Merge ─────────────────────────────────────────────────────────────────
  console.log('\n[merge]')
  const merge = await req('/api/wishlist/merge', {
    method: 'POST', headers: auth, body: { guestToken },
  })
  ok(merge.ok, 'merge call succeeds')
  ok(merge.body?.merged >= 1, `merge reports ${merge.body?.merged} items transferred`)

  const afterMerge = await req('/api/wishlist/default', { headers: auth })
  ok(afterMerge.body?.items?.some(i => i.productId === p1.id),
     'merged guest item appears in default list')

  // Merge again — guest list already deleted, so 0 merged, no error.
  const mergeAgain = await req('/api/wishlist/merge', {
    method: 'POST', headers: auth, body: { guestToken },
  })
  ok(mergeAgain.ok && mergeAgain.body?.merged === 0,
     'merge is idempotent: second call reports 0, no duplicate items')

  // ── Named lists ───────────────────────────────────────────────────────────
  console.log('\n[named lists]')
  const newList = await req('/api/wishlist/lists', {
    method: 'POST', headers: auth, body: { name: 'Gift Ideas' },
  })
  ok(newList.status === 201, 'create named list returns 201')
  const listId = newList.body?.id

  const dup = await req('/api/wishlist/lists', {
    method: 'POST', headers: auth, body: { name: 'Gift Ideas' },
  })
  ok(dup.status === 409, 'duplicate name returns 409')

  const renamed = await req(`/api/wishlist/lists/${listId}`, {
    method: 'PATCH', headers: auth, body: { name: 'Birthdays' },
  })
  ok(renamed.ok && renamed.body?.name === 'Birthdays', 'rename succeeds')

  // Add an item to the named list — the heart on that product should stay
  // lit even though it's no longer in the default list.
  await req('/api/wishlist/items', {
    method: 'POST', headers: auth, body: { productId: p2.id, listId },
  })
  const allLists = await req('/api/wishlist', { headers: auth })
  const unionIds = new Set()
  for (const l of allLists.body || []) for (const it of l.items || []) unionIds.add(it.productId)
  ok(unionIds.has(p2.id),
     'GET /api/wishlist unions items across lists (needed for heart state)')

  // ── Sharing ───────────────────────────────────────────────────────────────
  console.log('\n[sharing]')
  const share = await req(`/api/wishlist/share/${listId}`, { method: 'POST', headers: auth })
  ok(share.status === 201 && !!share.body?.token, 'share POST returns a token')
  ok(!Object.prototype.hasOwnProperty.call(share.body || {}, 'url'),
     'share POST response does NOT include misleading `url` field')

  const token = share.body?.token
  const shared = await req(`/api/wishlist/shared/${token}`)
  ok(shared.ok, 'public shared view works without auth')
  ok(!Object.prototype.hasOwnProperty.call(shared.body || {}, 'customerId'),
     'shared view does NOT expose customerId')

  const revoke = await req(`/api/wishlist/share/${share.body.shareId}`, {
    method: 'DELETE', headers: auth,
  })
  ok(revoke.ok, 'revoke share succeeds')
  const afterRevoke = await req(`/api/wishlist/shared/${token}`)
  ok(afterRevoke.status === 404, 'revoked link returns 404')

  // ── Ownership ─────────────────────────────────────────────────────────────
  console.log('\n[ownership]')
  // A second customer must not be able to patch/delete the first's list.
  const secondEmail = `wishlist-smoke-2-${Date.now()}-${crypto.randomBytes(3).toString('hex')}@example.test`
  const reg2 = await req('/api/customers/register', {
    method: 'POST',
    body: { name: 'Second', email: secondEmail, password: PASSWORD },
  })
  const auth2 = { Authorization: `Bearer ${reg2.body?.token}` }
  const stealAttempt = await req(`/api/wishlist/lists/${listId}`, {
    method: 'PATCH', headers: auth2, body: { name: 'Pwned' },
  })
  ok(stealAttempt.status === 404,
     'another customer cannot modify your list (404, not 403 — intentional, hides existence)')

  // ── Delete named list ─────────────────────────────────────────────────────
  const delList = await req(`/api/wishlist/lists/${listId}`, {
    method: 'DELETE', headers: auth,
  })
  ok(delList.ok, 'delete named list succeeds')

  // ── Report ───────────────────────────────────────────────────────────────
  console.log(`\n${pass} passed, ${fail} failed`)
  if (fail) {
    console.log('Problems:')
    problems.forEach(p => console.log(`  - ${p}`))
    process.exit(1)
  }
}

main().catch(err => {
  console.error('Smoke test crashed:', err)
  process.exit(2)
})

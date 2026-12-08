// End-to-end smoke test for the customer account routes.
//
//   node server/scripts/smoke-account.js
//
// Hits a live server on BASE_URL (default http://localhost:3000). Covers the
// changes in /feature/toca-account-functionality-repair: email validation,
// atomic registration, hashed reset tokens, change-password endpoint, default-
// address exclusivity, and ownership enforcement on orders + addresses.
//
// Creates its own disposable customer accounts and exits non-zero on first
// failure.

import crypto from 'crypto'

const BASE = process.env.BASE_URL || 'http://localhost:3000'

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
  return { status: res.status, ok: res.ok, body: json }
}

function mkEmail(tag) {
  return `smoke-account-${tag}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}@example.test`
}

async function main() {
  console.log(`Account smoke — target: ${BASE}`)

  // ── Registration validation ───────────────────────────────────────────────
  console.log('\n[register — validation]')
  const r1 = await req('/api/customers/register', { method: 'POST', body: {} })
  ok(r1.status === 400 && /required/i.test(r1.body?.error || ''), 'missing email+password → 400')
  const r2 = await req('/api/customers/register', { method: 'POST', body: { email: 'nope', password: 'abcd1234' } })
  ok(r2.status === 400 && /valid/i.test(r2.body?.error || ''), 'malformed email → 400 "valid"')
  const r3 = await req('/api/customers/register', { method: 'POST', body: { email: mkEmail('weak'), password: 'short' } })
  ok(r3.status === 400 && /8/.test(r3.body?.error || ''), 'short password → 400 mentioning 8')

  // ── Happy-path register + duplicate ───────────────────────────────────────
  console.log('\n[register — happy path]')
  const email = mkEmail('happy')
  const r4 = await req('/api/customers/register', { method: 'POST', body: { name: 'Smoke', email, password: 'abcd1234!' } })
  ok(r4.status === 201 && !!r4.body?.token, 'register returns 201 + token')
  const jwt = r4.body?.token
  const auth = { Authorization: `Bearer ${jwt}` }
  ok(r4.body?.customer?.email === email.toLowerCase(), 'email stored lowercased')

  const r5 = await req('/api/customers/register', { method: 'POST', body: { name: 'Smoke', email, password: 'abcd1234!' } })
  ok(r5.status === 409, 'duplicate email → 409 (not 500)')

  // Concurrent duplicate registrations — proves atomic path handles the race.
  console.log('\n[register — race]')
  const raceEmail = mkEmail('race')
  const racers = Array.from({ length: 5 }, () => req('/api/customers/register', {
    method: 'POST',
    body: { name: 'Racer', email: raceEmail, password: 'abcd1234!' },
  }))
  const raceResults = await Promise.all(racers)
  const winners = raceResults.filter(r => r.status === 201).length
  const conflicts = raceResults.filter(r => r.status === 409).length
  const other = raceResults.filter(r => r.status !== 201 && r.status !== 409)
  ok(winners === 1, `exactly one of 5 concurrent registrations wins (got ${winners})`)
  ok(conflicts >= 1 && other.length === 0,
     `the losers get 409, never 500 (409: ${conflicts}, other: ${other.length})`)

  // ── Login ─────────────────────────────────────────────────────────────────
  console.log('\n[login]')
  const bad = await req('/api/customers/login', { method: 'POST', body: { email, password: 'wrong' } })
  ok(bad.status === 401, 'wrong password → 401')
  const unknown = await req('/api/customers/login', { method: 'POST', body: { email: mkEmail('ghost'), password: 'abcd1234!' } })
  ok(unknown.status === 401, 'unknown account → same 401 (no enumeration)')
  const good = await req('/api/customers/login', { method: 'POST', body: { email, password: 'abcd1234!' } })
  ok(good.status === 200 && !!good.body?.token, 'correct password → 200 + token')

  // ── Me / profile ──────────────────────────────────────────────────────────
  console.log('\n[profile]')
  const me = await req('/api/customers/me', { headers: auth })
  ok(me.ok && !Object.prototype.hasOwnProperty.call(me.body || {}, 'passwordHash'),
     '/me response does NOT include passwordHash')
  const patched = await req('/api/customers/me', {
    method: 'PATCH', headers: auth, body: { name: '  Trimmed Name  ' },
  })
  ok(patched.ok && patched.body?.name === 'Trimmed Name', 'name is trimmed on update')
  const emailChange = await req('/api/customers/me', {
    method: 'PATCH', headers: auth, body: { email: mkEmail('hijack') },
  })
  ok(emailChange.status === 400, 'email change via /me is rejected (needs re-verification)')

  // ── Change password ───────────────────────────────────────────────────────
  console.log('\n[change password]')
  const noCurrent = await req('/api/customers/me/password', {
    method: 'POST', headers: auth, body: { newPassword: 'newPass123' },
  })
  ok(noCurrent.status === 400, 'missing currentPassword → 400')
  const wrongCurrent = await req('/api/customers/me/password', {
    method: 'POST', headers: auth, body: { currentPassword: 'wrong', newPassword: 'newPass123' },
  })
  ok(wrongCurrent.status === 401, 'wrong currentPassword → 401')
  const sameAgain = await req('/api/customers/me/password', {
    method: 'POST', headers: auth, body: { currentPassword: 'abcd1234!', newPassword: 'abcd1234!' },
  })
  ok(sameAgain.status === 400, 'new === current → 400')
  const changed = await req('/api/customers/me/password', {
    method: 'POST', headers: auth, body: { currentPassword: 'abcd1234!', newPassword: 'newPass123!' },
  })
  ok(changed.ok, 'change password succeeds')
  const oldStill = await req('/api/customers/login', {
    method: 'POST', body: { email, password: 'abcd1234!' },
  })
  ok(oldStill.status === 401, 'old password no longer works after change')
  const newWorks = await req('/api/customers/login', {
    method: 'POST', body: { email, password: 'newPass123!' },
  })
  ok(newWorks.ok, 'new password works for login')
  // The old `auth` JWT is now dead (session invalidation — correctly rejected
  // by the middleware since our password changed). Rebind so later tests on
  // this same account use a live token.
  const authAfter = { Authorization: `Bearer ${newWorks.body.token}` }
  Object.assign(auth, authAfter)

  // ── Forgot/reset password — covers the hashed-token path ──────────────────
  console.log('\n[password reset]')
  const forgot = await req('/api/customers/forgot-password', { method: 'POST', body: { email } })
  ok(forgot.ok, 'forgot-password with valid email → 200')
  const forgotGhost = await req('/api/customers/forgot-password', { method: 'POST', body: { email: mkEmail('ghost2') } })
  ok(forgotGhost.ok, 'forgot-password with unknown email → same 200 (no enumeration)')
  const forgotMalformed = await req('/api/customers/forgot-password', { method: 'POST', body: { email: 'notanemail' } })
  ok(forgotMalformed.ok, 'forgot-password with malformed email → same 200 (no enumeration)')
  const resetBad = await req('/api/customers/reset-password', {
    method: 'POST', body: { token: 'fake-token', newPassword: 'whatever123' },
  })
  ok(resetBad.status === 400, 'reset with bogus token → 400')

  // ── Addresses — default exclusivity ───────────────────────────────────────
  console.log('\n[addresses — default exclusivity]')
  const addrA = await req('/api/customers/me/addresses', {
    method: 'POST', headers: auth,
    body: { street: '1 Test St', city: 'Johannesburg', province: 'Gauteng', postalCode: '2000' },
  })
  ok(addrA.status === 201 && addrA.body?.isDefault === true,
     'first address auto-becomes default even if caller did not say so')
  const addrB = await req('/api/customers/me/addresses', {
    method: 'POST', headers: auth,
    body: { street: '2 Test St', city: 'Cape Town', province: 'WC', postalCode: '8000', isDefault: true },
  })
  ok(addrB.status === 201 && addrB.body?.isDefault === true, 'second isDefault=true address created')
  const list = await req('/api/customers/me/addresses', { headers: auth })
  const defaults = (list.body || []).filter(a => a.isDefault)
  ok(defaults.length === 1 && defaults[0].id === addrB.body.id,
     `exactly one default after switching (count=${defaults.length})`)
  const delDefault = await req(`/api/customers/me/addresses/${addrB.body.id}`, { method: 'DELETE', headers: auth })
  ok(delDefault.status === 204, 'delete default address → 204')
  const afterDel = await req('/api/customers/me/addresses', { headers: auth })
  const promoted = (afterDel.body || []).filter(a => a.isDefault)
  ok(promoted.length === 1 && promoted[0].id === addrA.body.id,
     'remaining address auto-promoted to default')

  // Address validation
  const bad1 = await req('/api/customers/me/addresses', {
    method: 'POST', headers: auth, body: { city: 'JHB' },
  })
  ok(bad1.status === 400, 'address missing required fields → 400 (not 500)')

  // ── Verified email-change flow ────────────────────────────────────────────
  console.log('\n[email change]')
  const ecEmail = mkEmail('ec')
  const ecReg = await req('/api/customers/register', {
    method: 'POST', body: { name: 'EC', email: ecEmail, password: 'ec-pass-1!' },
  })
  const ecAuth = { Authorization: `Bearer ${ecReg.body.token}` }

  // Needs the current password — stolen JWT alone can't pivot the email.
  const ecNoPw = await req('/api/customers/me/email-change', {
    method: 'POST', headers: ecAuth, body: { newEmail: mkEmail('ec-new') },
  })
  ok(ecNoPw.status === 400, 'email-change without currentPassword → 400')

  const ecWrongPw = await req('/api/customers/me/email-change', {
    method: 'POST', headers: ecAuth,
    body: { newEmail: mkEmail('ec-new'), currentPassword: 'wrong' },
  })
  ok(ecWrongPw.status === 401, 'email-change with wrong currentPassword → 401')

  // Malformed new email is rejected.
  const ecBadEmail = await req('/api/customers/me/email-change', {
    method: 'POST', headers: ecAuth,
    body: { newEmail: 'nope', currentPassword: 'ec-pass-1!' },
  })
  ok(ecBadEmail.status === 400, 'email-change with malformed email → 400')

  // New email already owned by someone else — same 200 shape as success,
  // so the endpoint can't be used to enumerate registered emails.
  const takenEmail = mkEmail('taken')
  await req('/api/customers/register', {
    method: 'POST', body: { name: 'Taken', email: takenEmail, password: 'xx-1234567!' },
  })
  const ecTaken = await req('/api/customers/me/email-change', {
    method: 'POST', headers: ecAuth,
    body: { newEmail: takenEmail, currentPassword: 'ec-pass-1!' },
  })
  ok(ecTaken.ok, 'email-change with already-taken email → same 200 (no enumeration)')

  // Me should NOT show a pending_email for that request (since sendable=false).
  const meAfterTaken = await req('/api/customers/me', { headers: ecAuth })
  ok(!meAfterTaken.body?.pendingEmail, '/me does not surface a pending_email for a taken-address request')

  // Request a real pending email change.
  const ecNewEmail = mkEmail('ec-target')
  const ecReq = await req('/api/customers/me/email-change', {
    method: 'POST', headers: ecAuth,
    body: { newEmail: ecNewEmail, currentPassword: 'ec-pass-1!' },
  })
  ok(ecReq.ok, 'email-change request with valid inputs → 200')

  const meAfterReq = await req('/api/customers/me', { headers: ecAuth })
  ok(meAfterReq.body?.pendingEmail === ecNewEmail.toLowerCase(),
     '/me surfaces pendingEmail after a valid request')

  // Confirm with a bogus token → 400.
  const ecConfirmBad = await req('/api/customers/email-change/confirm', {
    method: 'POST', body: { token: 'not-a-real-token' },
  })
  ok(ecConfirmBad.status === 400, 'email-change confirm with bogus token → 400')

  // Cancel the pending change.
  const ecCancel = await req('/api/customers/me/email-change', {
    method: 'DELETE', headers: ecAuth,
  })
  ok(ecCancel.status === 204, 'cancel pending email change → 204')
  const meAfterCancel = await req('/api/customers/me', { headers: ecAuth })
  ok(!meAfterCancel.body?.pendingEmail, '/me no longer shows a pending_email after cancel')

  // ── Session invalidation on password change ───────────────────────────────
  console.log('\n[session invalidation]')
  // Fresh account so the earlier change-password burst can't skew this.
  const sivEmail = mkEmail('siv')
  const sivReg = await req('/api/customers/register', {
    method: 'POST', body: { name: 'SIV', email: sivEmail, password: 'siv-pass-1!' },
  })
  const sivJwt = sivReg.body?.token
  const sivAuth = { Authorization: `Bearer ${sivJwt}` }
  const sivWorks = await req('/api/customers/me', { headers: sivAuth })
  ok(sivWorks.ok, 'new JWT works right after register')

  // One-second delay so new_date() > jwt iat even on sub-second clocks.
  await new Promise(r => setTimeout(r, 1200))
  const sivChange = await req('/api/customers/me/password', {
    method: 'POST', headers: sivAuth,
    body: { currentPassword: 'siv-pass-1!', newPassword: 'siv-pass-2!' },
  })
  ok(sivChange.ok, 'password change succeeds')

  const sivReuse = await req('/api/customers/me', { headers: sivAuth })
  ok(sivReuse.status === 401, 'old JWT rejected after password change (session invalidated)')

  const sivNewLogin = await req('/api/customers/login', {
    method: 'POST', body: { email: sivEmail, password: 'siv-pass-2!' },
  })
  ok(sivNewLogin.ok && !!sivNewLogin.body?.token, 'fresh login after change returns a working JWT')
  const sivNewAuth = { Authorization: `Bearer ${sivNewLogin.body.token}` }
  const sivNewHits = await req('/api/customers/me', { headers: sivNewAuth })
  ok(sivNewHits.ok, 'post-change JWT works for authenticated endpoints')

  // ── Cross-account access ─────────────────────────────────────────────────
  console.log('\n[cross-account]')
  const otherReg = await req('/api/customers/register', {
    method: 'POST', body: { name: 'Other', email: mkEmail('other'), password: 'abcd1234!' },
  })
  const auth2 = { Authorization: `Bearer ${otherReg.body.token}` }
  const stealAddr = await req(`/api/customers/me/addresses/${addrA.body.id}`, {
    method: 'PATCH', headers: auth2, body: { street: 'PWNED' },
  })
  ok(stealAddr.status === 404, 'another customer cannot patch your address (404)')
  const stealDel = await req(`/api/customers/me/addresses/${addrA.body.id}`, {
    method: 'DELETE', headers: auth2,
  })
  ok(stealDel.status === 404, 'another customer cannot delete your address (404)')
  const noAuth = await req('/api/customers/me')
  ok(noAuth.status === 401, 'no token on /me → 401')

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

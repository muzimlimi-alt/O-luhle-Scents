import jwt from 'jsonwebtoken'
import prisma from '../lib/prisma.js'
import { hasPermission } from '../lib/permissions.js'

export function requireAuth(req, res, next) {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' })
  }

  const token = header.slice(7)
  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] })
    req.token = token
    next()
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' })
  }
}

// The four roles the Admin Users UI lets you assign (admin-dashboard/src/pages/AdminUsers.jsx).
// Previously requireAdmin only accepted the literal string 'ADMIN', so any account
// created with one of the other three roles could log in but was 403'd on every
// single admin endpoint — the role tiers existed in the UI but did nothing. This
// restores real access for all four, then requireRole()/the auditor check below
// add the actual least-privilege tiering back on top.
const VALID_ADMIN_ROLES = ['admin', 'shop_manager', 'staff', 'auditor']

// Admin JWTs used to be pure stateless bearer tokens — valid for their full
// 7-day life with no way to invalidate one early (POPIA audit finding F6).
// Every admin login now also writes an AdminSession row; this checks the
// presented token still has a live one before honouring it, so deleting that
// row (logout, or an admin force-revoking another admin's sessions) actually
// ends the session instead of just being a cosmetic log-out button.
//
// This used to issue one DB query per authenticated admin request. The admin
// dashboard fires 5–10 API calls to populate itself, which was 5–10 identical
// lookups per page load. A 30-second in-memory cache keeps the revocation
// window tight (admin sessions live for 7 days — a 30 s eventual-consistency
// window is well under that threat model) while cutting DB load.
// `invalidateSessionCache(token)` is called from the logout path so a
// deliberate logout is still immediate.
const SESSION_CACHE_TTL_MS = 30_000
const sessionCache = new Map() // token -> { live: boolean, until: epoch_ms }

function cacheGet(token) {
  const hit = sessionCache.get(token)
  if (!hit) return null
  if (hit.until <= Date.now()) {
    sessionCache.delete(token)
    return null
  }
  return hit.live
}

function cacheSet(token, live) {
  sessionCache.set(token, { live, until: Date.now() + SESSION_CACHE_TTL_MS })
  // Entries are small (one bool + a number) but the map itself grows with
  // distinct tokens. Keep it bounded so a long-lived server doesn't drift.
  if (sessionCache.size > 500) {
    const first = sessionCache.keys().next().value
    sessionCache.delete(first)
  }
}

export function invalidateSessionCache(token) {
  if (token) sessionCache.delete(token)
}

// Called from force-revoke paths (admin kicking another admin out, or
// password reset wiping their sessions). We don't know which tokens
// belonged to the affected admin, so we drop the whole cache. Cheap —
// the cache is at most ~500 entries, and a cold cache just means the
// next few admin requests each pay for one session lookup.
export function clearSessionCache() {
  sessionCache.clear()
}

// Test-only probe. Not for production use — the public API is
// `requireAdmin`/`requireAuth` wrapping JWT decode. This lets tests
// assert cache hit/miss semantics without constructing a signed JWT.
// Named with a leading underscore so no production caller mistakes it.
export const _hasLiveSessionForTests = hasLiveSession

async function hasLiveSession(token) {
  const cached = cacheGet(token)
  if (cached !== null) return cached
  const session = await prisma.adminSession.findFirst({
    where: { token, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
  })
  const live = !!session
  cacheSet(token, live)
  return live
}

// For public routes that show extra data to admins (drafts, costs). Returns the
// decoded admin only for a valid admin token with a live session; anything else
// (no header, a customer token, a forged header) is treated as a visitor.
export async function getAdminFromRequest(req) {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) return null
  const token = header.slice(7)
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] })
    if (decoded.type === 'customer') return null
    if (!VALID_ADMIN_ROLES.includes(decoded.role?.toLowerCase())) return null
    if (!(await hasLiveSession(token))) return null
    return decoded
  } catch {
    return null
  }
}

export function requireAdmin(req, res, next) {
  requireAuth(req, res, async () => {
    const role = req.user.role?.toLowerCase()
    if (!VALID_ADMIN_ROLES.includes(role)) {
      return res.status(403).json({ error: 'Admin access required' })
    }
    if (!(await hasLiveSession(req.token))) {
      return res.status(401).json({ error: 'Session has been signed out. Please log in again.' })
    }
    // Auditor is read-only by design (internal-oversight role) — enforced here
    // once, centrally, rather than needing every route file to remember it.
    if (role === 'auditor' && req.method !== 'GET') {
      return res.status(403).json({ error: 'Auditor accounts have read-only access' })
    }
    // admin_ops.js audit-log writes read req.adminId, not req.user.id
    req.adminId = req.user.id
    next()
  })
}

// Stricter gate for finance/banking/system-configuration areas a Shop Manager
// or Staff account has no operational need to touch. Mounted in front of an
// entire router (see server/src/index.js) so the sensitive routes don't need
// per-endpoint changes — Express runs this before the router's own middleware.
export function requireRole(...roles) {
  const wanted = roles.map((r) => r.toLowerCase())
  return (req, res, next) => {
    requireAuth(req, res, async () => {
      const role = req.user.role?.toLowerCase()
      if (!wanted.includes(role)) {
        return res.status(403).json({ error: 'Insufficient permissions for this action' })
      }
      if (!(await hasLiveSession(req.token))) {
        return res.status(401).json({ error: 'Session has been signed out. Please log in again.' })
      }
      if (role === 'auditor' && req.method !== 'GET') {
        return res.status(403).json({ error: 'Auditor accounts have read-only access' })
      }
      req.adminId = req.user.id
      next()
    })
  }
}

// Fine-grained permission gate — delegates the role → allowed-actions
// decision to lib/permissions.js. Same guarantees as requireAdmin otherwise:
// one of the valid admin roles, a live session row, and the auditor-is-GET
// -only rule applied centrally so we don't have to remember it per route.
//
// Prefer this over bare requireAdmin for any route added from here on; the
// permission key reads like a policy, which is both easier to audit and
// safer to extend (missing-from-the-matrix defaults to deny).
export function requirePerm(resource, action) {
  return (req, res, next) => {
    requireAuth(req, res, async () => {
      const role = req.user.role?.toLowerCase()
      if (!VALID_ADMIN_ROLES.includes(role)) {
        return res.status(403).json({ error: 'Admin access required' })
      }
      if (!(await hasLiveSession(req.token))) {
        return res.status(401).json({ error: 'Session has been signed out. Please log in again.' })
      }
      if (role === 'auditor' && req.method !== 'GET') {
        return res.status(403).json({ error: 'Auditor accounts have read-only access' })
      }
      if (!hasPermission(role, resource, action)) {
        return res.status(403).json({
          error: `Your role (${role}) is not permitted to ${action} ${resource}.`,
        })
      }
      req.adminId = req.user.id
      next()
    })
  }
}

// Customer-facing auth (server/src/routes/customers.js). Customer tokens
// carry an explicit `type: 'customer'` claim (admin tokens have no such
// claim) so the two token types can never be mistaken for one another —
// fully additive, existing admin tokens are unaffected. Customer sessions
// are intentionally NOT tracked in AdminSession — that table is admin-only.
//
// A Customer row carries a password_changed_at timestamp that bumps whenever
// the password rotates (self-service change, email-reset, registration). If
// the presented JWT was issued before that moment, we reject it — so a
// stolen token stops working the instant the real owner changes their
// password. Rows that pre-date this mechanism have password_changed_at
// NULL and are treated as "no floor" (existing sessions keep working).
export function requireCustomer(req, res, next) {
  requireAuth(req, res, async () => {
    if (req.user.type !== 'customer') {
      return res.status(403).json({ error: 'Customer access required' })
    }
    try {
      const problem = await customerTokenProblem(req.user)
      if (problem) return res.status(401).json({ error: problem })
    } catch (err) {
      console.error('[requireCustomer] passwordChangedAt check failed:', err?.message)
      return res.status(500).json({ error: 'Authentication check failed' })
    }
    req.customerId = req.user.id
    next()
  })
}

// Why a verified customer token should still be refused, or null if it's good.
async function customerTokenProblem(decoded) {
  // Raw SQL because the Prisma client hasn't been regenerated for the new
  // column yet (Windows holds the Prisma DLL open while the server runs).
  // The column exists in the DB — see migration 20261208000000_add_password_changed_at.
  const rows = await prisma.$queryRaw`SELECT password_changed_at FROM customers WHERE id = ${decoded.id}::uuid LIMIT 1`
  const row = rows?.[0]
  if (!row) return 'Account not found'
  // JWT `iat` is stored in seconds (floor'd), password_changed_at in
  // milliseconds — comparing raw would reject a token signed in the same
  // second as its own password update. Floor both to seconds first.
  const changedAt = row.password_changed_at
  if (changedAt) {
    const iatSec = Math.floor((decoded.iat || 0))
    const changedSec = Math.floor(new Date(changedAt).getTime() / 1000)
    if (iatSec < changedSec) return 'Session expired — please sign in again'
  }
  return null
}

// For public routes that do a little more for a signed-in customer (e.g. the
// testimonial form, which can carry product reviews). Sets req.customerId only
// for a current customer token; anything else — no header, an admin token, an
// expired or revoked one — carries on as an anonymous visitor, never a 401.
export function optionalCustomer(req, res, next) {
  const header = req.headers.authorization
  if (!header?.startsWith('Bearer ')) return next()
  let decoded
  try {
    decoded = jwt.verify(header.slice(7), process.env.JWT_SECRET, { algorithms: ['HS256'] })
  } catch {
    return next()
  }
  if (decoded.type !== 'customer') return next()
  customerTokenProblem(decoded)
    .then((problem) => { if (!problem) req.customerId = decoded.id })
    .catch((err) => console.error('[optionalCustomer] token check failed:', err?.message))
    .finally(() => next())
}

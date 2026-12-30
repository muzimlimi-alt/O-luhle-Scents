import { Router } from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import prisma from '../lib/prisma.js'
import { loginLimiter } from '../middleware/rateLimit.js'
import { requireAuth, invalidateSessionCache } from '../middleware/auth.js'

const router = Router()

// Per-account brute-force protection. IP-based rate limiting (loginLimiter)
// stops naive attacks but doesn't help against distributed credential stuffing
// targeting a single email. This map tracks recent failures per normalised
// email and locks the account for a progressive cooldown after MAX_ATTEMPTS.
const LOGIN_ATTEMPTS = new Map()
const MAX_ATTEMPTS = 5
const BASE_LOCKOUT_MS = 15 * 60 * 1000

function getAttemptRecord(email) {
  const key = email.toLowerCase().trim()
  if (!LOGIN_ATTEMPTS.has(key)) LOGIN_ATTEMPTS.set(key, { count: 0, lockedUntil: null })
  return LOGIN_ATTEMPTS.get(key)
}

function recordFailedAttempt(email) {
  const rec = getAttemptRecord(email)
  rec.count++
  if (rec.count >= MAX_ATTEMPTS) {
    rec.lockedUntil = new Date(Date.now() + BASE_LOCKOUT_MS)
  }
}

function clearAttempts(email) {
  LOGIN_ATTEMPTS.delete(email.toLowerCase().trim())
}

function isLockedOut(email) {
  const rec = getAttemptRecord(email)
  if (!rec.lockedUntil) return false
  if (new Date() > rec.lockedUntil) {
    clearAttempts(email)
    return false
  }
  return true
}

// Evict stale entries every 30 minutes to prevent unbounded growth
setInterval(() => {
  const now = new Date()
  for (const [key, rec] of LOGIN_ATTEMPTS) {
    if (rec.lockedUntil && now > rec.lockedUntil) LOGIN_ATTEMPTS.delete(key)
    else if (!rec.lockedUntil && rec.count === 0) LOGIN_ATTEMPTS.delete(key)
  }
}, 30 * 60 * 1000).unref()

// POST /api/auth/login — Admin specifically
router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const { email, password } = req.body
    if (!email || !password) {
      return res.status(400).json({ error: 'email and password are required' })
    }

    if (isLockedOut(email)) {
      return res.status(429).json({ error: 'Account temporarily locked due to too many failed attempts. Please try again later.' })
    }

    const admin = await prisma.adminUser.findUnique({ where: { email: email.toLowerCase().trim() } })

    // Constant-time path: always run bcrypt.compare even when the account
    // doesn't exist, so the response timing can't distinguish "no such user"
    // from "wrong password". The dummy hash is a valid bcrypt string that will
    // never match any real password.
    const DUMMY_HASH = '$2a$12$000000000000000000000uGBBRRMwLCmfQAFLE2i/.DC0kKbrdcW'
    const valid = await bcrypt.compare(password, admin?.passwordHash || DUMMY_HASH)
    if (!admin || !admin.isActive || !valid) {
      recordFailedAttempt(email)
      return res.status(401).json({ error: 'Invalid credentials' })
    }

    clearAttempts(email)

    // Update Last Login
    await prisma.adminUser.update({
      where: { id: admin.id },
      data: { lastLogin: new Date() }
    })

    const token = jwt.sign(
      { id: admin.id, email: admin.email, role: admin.role, name: admin.name },
      process.env.JWT_SECRET,
      { algorithm: 'HS256', expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
    )

    // Tracked so this specific token can be revoked before it naturally
    // expires — logout below, or an admin force-revoking another admin's
    // sessions (admin_ops.js) both just delete this row. expiresAt mirrors
    // the JWT's own `exp` claim so the two can never drift apart.
    const { exp } = jwt.decode(token)
    await prisma.adminSession.create({
      data: { adminUserId: admin.id, token, expiresAt: new Date(exp * 1000) },
    })

    res.json({
      token,
      user: { id: admin.id, email: admin.email, name: admin.name, role: admin.role },
    })
  } catch (err) {
    console.error('[Login Failure]', err);
    next(err);
  }
})

// POST /api/auth/logout — ends this token's session immediately, rather than
// leaving it valid (just discarded client-side) until it naturally expires.
router.post('/logout', requireAuth, async (req, res, next) => {
  try {
    await prisma.adminSession.deleteMany({ where: { token: req.token } })
    // Deliberate logout bypasses the 30 s session-cache TTL so the next
    // request with this token 401s immediately, not up to 30 s later.
    invalidateSessionCache(req.token)
    res.json({ success: true })
  } catch (err) { next(err) }
})

// GET /api/auth/me — verify session, returns identity + the flattened
// permission catalogue for the user's role so the admin UI can grey out
// buttons the server would reject anyway. See lib/permissions.js.
router.get('/me', async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization
    if (!authHeader?.startsWith('Bearer ')) return res.status(401).json({ error: 'No authorization header' })

    const token = authHeader.slice(7)
    const decoded = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] })

    const admin = await prisma.adminUser.findUnique({ where: { id: decoded.id } })
    if (!admin || !admin.isActive) return res.status(401).json({ error: 'Session expired' })

    const session = await prisma.adminSession.findFirst({
      where: { token, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
    })
    if (!session) return res.status(401).json({ error: 'Session expired' })

    const { permissionsForRole } = await import('../lib/permissions.js')
    res.json({
      id: admin.id,
      email: admin.email,
      name: admin.name,
      role: admin.role,
      permissions: permissionsForRole(admin.role),
    })
  } catch (err) {
    res.status(401).json({ error: 'Session expired' })
  }
})


export default router

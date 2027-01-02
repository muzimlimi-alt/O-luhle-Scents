// GET /api/_perf/stats — Phase 1 observability endpoint.
//
// Admin-only via requirePerm('perf', 'read') — per the perf programme's
// §1 house rule ("use requirePerm + the permission matrix for new admin
// routes, not requireAdmin"). The in-process perf-stats module computes
// the snapshot; this route just exposes it.
//
// Deliberately NOT /api/admin/_perf — admin routes mounted under
// /api/admin go through the shared audit-log and role gates that aren't
// relevant here and would make the endpoint cost more than it reports.
// The _perf prefix also marks it as diagnostic, not public catalogue.
import express from 'express'
import perfStats from '../lib/perfStats.js'
import prisma from '../lib/prisma.js'
import { requirePerm } from '../middleware/auth.js'
import { rumLimiter } from '../middleware/rateLimit.js'

const router = express.Router()

router.get('/stats', requirePerm('perf', 'read'), (_req, res) => {
  res.set('Cache-Control', 'no-store')
  res.json(perfStats.snapshot())
})

// Phase 8 F8.1 — Real-user Core Web Vitals ingestion.
//
// Unauthenticated (storefront visitors aren't signed in) and
// rate-limited. The validation below is a strict allowlist: every
// field is checked, every allowed value is fixed, and anything else
// produces a 400 with zero DB write. There is no customer id or
// session field on the schema, so PII cannot be persisted even by
// mistake.
const ALLOWED_METRICS = new Set(['LCP', 'CLS', 'INP', 'FCP', 'TTFB'])
const ALLOWED_DEVICE_TYPES = new Set(['desktop', 'mobile', 'tablet'])
const PATH_RE = /^\/[\w\-./]{0,200}$/
// CLS is unitless (0..1-ish); everything else is ms. 60000 ms is an
// easy generous ceiling — a real LCP of 60 s is already broken.
const MAX_VALUE = 60000

export function validateRumPayload(body) {
  if (!body || typeof body !== 'object') return 'body must be an object'
  const { metric, value, path, deviceType } = body
  if (typeof metric !== 'string' || !ALLOWED_METRICS.has(metric)) return 'metric must be one of LCP/CLS/INP/FCP/TTFB'
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MAX_VALUE) return 'value must be a finite number 0..60000'
  if (typeof path !== 'string' || !PATH_RE.test(path)) return 'path must match /^\\/[\\w\\-\\./]{0,200}$/'
  // Reject `..` (path-traversal-shaped) and `//` (protocol-relative-shaped)
  // even though neither is dangerous in the DB column — we'd rather not
  // emit a sample whose path is meaningless for aggregation.
  if (path.includes('..') || path.includes('//')) return 'path must not contain .. or //'
  if (typeof deviceType !== 'string' || !ALLOWED_DEVICE_TYPES.has(deviceType)) return 'deviceType must be desktop|mobile|tablet'
  // Reject any extra keys — the client must stay minimal forever. A
  // sneak-added `userId` field should be caught here, not silently
  // accepted.
  const allowed = new Set(['metric', 'value', 'path', 'deviceType'])
  for (const k of Object.keys(body)) {
    if (!allowed.has(k)) return `unexpected field: ${k}`
  }
  return null
}

router.post('/rum', rumLimiter, express.json({ limit: '1kb' }), async (req, res, next) => {
  try {
    const err = validateRumPayload(req.body)
    if (err) return res.status(400).json({ error: err })
    const { metric, value, path, deviceType } = req.body
    await prisma.perfRumSample.create({ data: { metric, value, path, deviceType } })
    // 204 — sendBeacon ignores the body anyway. Saves bytes on a
    // chatty endpoint.
    res.status(204).end()
  } catch (e) { next(e) }
})

export default router

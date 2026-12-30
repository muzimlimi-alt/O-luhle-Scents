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
import { requirePerm } from '../middleware/auth.js'

const router = express.Router()

router.get('/stats', requirePerm('perf', 'read'), (_req, res) => {
  res.set('Cache-Control', 'no-store')
  res.json(perfStats.snapshot())
})

export default router

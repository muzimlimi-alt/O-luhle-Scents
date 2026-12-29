/**
 * Admin Aramex Routes — /api/admin/aramex
 *
 * Lets an admin verify the Aramex (nService) connection from the
 * Shipping → Integrations tab without leaving the portal.
 *
 *   POST /test — verify the stored credentials with a sample rate request.
 *
 * Credentials (aramex_email / aramex_password / aramex_account_number) are read
 * by the adapter from GlobalSettings, saved by the Integrations UI through the
 * shared settings endpoint — nothing secret passes through here, and nothing
 * secret is ever returned.
 */

import { Router } from 'express'
import { requirePerm } from '../middleware/auth.js'
import aramex from '../lib/couriers/aramex.js'

const router = Router()

// POST /test — verify connectivity/credentials via a sample rate request.
router.post('/test', requirePerm('shipping', 'read'), async (req, res, next) => {
  try {
    const conn = await aramex.testConnection()
    return res.json({ ok: !!conn.ok, message: conn.message })
  } catch (err) {
    next(err)
  }
})

export default router

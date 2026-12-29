/**
 * Public conversion-funnel analytics for the account-registration experience.
 * Mounted at /api/analytics (the admin reporting lives under
 * /api/admin/analytics). Storefront visitors — including unauthenticated
 * guests — POST lightweight, PII-free events here so we can see where account
 * prompts are shown/clicked and where registrations complete.
 *
 * Hardening: the event type must be on a fixed whitelist, meta is reduced to a
 * couple of short string fields (no customer id, email, password or payment
 * data is ever accepted or stored), and the endpoint is rate-limited.
 */
import { Router } from 'express'
import prisma from '../lib/prisma.js'
import { cartLimiter } from '../middleware/rateLimit.js'

const router = Router()

// Only these event types are recorded; anything else is silently ignored so a
// forged/garbage type can't pollute the table.
const ALLOWED_TYPES = new Set([
  'prompt_shown',
  'prompt_dismissed',
  'cta_clicked',
  'registration_started',
  'registration_completed',
  'account_created_checkout',
  'account_created_post_purchase',
  'signed_in',
  'guest_order_claimed',
])

// Only these meta keys survive, each coerced to a short string. Keeps the
// payload to non-identifying context (which prompt, which page).
const ALLOWED_META_KEYS = ['placement', 'page']

function cleanMeta(meta) {
  if (!meta || typeof meta !== 'object') return null
  const out = {}
  for (const key of ALLOWED_META_KEYS) {
    if (meta[key] != null) out[key] = String(meta[key]).slice(0, 60)
  }
  return Object.keys(out).length ? out : null
}

// POST /api/analytics/event  — record one funnel event.
router.post('/event', cartLimiter, async (req, res) => {
  try {
    const type = String(req.body?.type || '').trim()
    if (!ALLOWED_TYPES.has(type)) return res.status(204).end() // ignore quietly
    const meta = cleanMeta(req.body?.meta)
    await prisma.$executeRaw`
      INSERT INTO customer_events (id, type, meta, created_at)
      VALUES (gen_random_uuid(), ${type}, ${meta ? JSON.stringify(meta) : null}::jsonb, now())`
    res.status(201).json({ ok: true })
  } catch (err) {
    // Analytics must never break the page — swallow and move on.
    res.status(204).end()
  }
})

export default router

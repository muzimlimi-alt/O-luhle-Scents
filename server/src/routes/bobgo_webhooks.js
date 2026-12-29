/**
 * Bob Go Webhook Routes — /api/webhooks/bobgo
 *
 * Receives shipment/tracking webhooks from Bob Go. Unlike TCG, Bob Go SIGNS its
 * webhooks, so the signature is the primary gate — and the body is still only a
 * trigger: the authoritative timeline and status are re-fetched from Bob Go's
 * tracking API (syncBobgoShipment), so a forged or replayed POST can never set a
 * status we did not confirm with the courier.
 *
 * Hardening:
 *   1. HMAC-SHA256 signature (bobgo-webhook-signature header, base64 over the
 *      raw body) verified against the configured signing secret. If a secret is
 *      set, an unsigned/mis-signed request 404s before any work. If none is set,
 *      we warn once and fall through (re-verification still protects us), so an
 *      already-registered webhook keeps working while the secret is added.
 *   2. Ack-first. Bob Go wants a prompt 200 and will retry otherwise, and its
 *      events can repeat — so we verify, acknowledge immediately, then process
 *      asynchronously. Processing is idempotent (deduped events, notify-once),
 *      so retries/duplicates are harmless.
 *   3. Rate limiting (webhookLimiter).
 *
 * The signing secret is read from GlobalSetting `bobgo_webhook_secret`
 * (Shipping → Integrations), with env `BOBGO_WEBHOOK_SECRET` as a fallback.
 */

import { Router } from 'express'
import { createHmac, timingSafeEqual } from 'crypto'
import prisma from '../lib/prisma.js'
import { syncBobgoShipment } from '../lib/dispatchService.js'
import { webhookLimiter } from '../middleware/rateLimit.js'

const router = Router()

router.use(webhookLimiter)

async function getSigningSecret() {
  const row = await prisma.globalSetting.findUnique({ where: { key: 'bobgo_webhook_secret' } })
  return (row?.value || process.env.BOBGO_WEBHOOK_SECRET || '').trim()
}

/**
 * Verify a Bob Go webhook signature. Pure & exported for testing. Computes
 * HMAC-SHA256 (base64) over the exact raw bytes and timing-safe compares it to
 * the presented header (tolerating an optional "sha256=" prefix). A missing/
 * empty body or signature fails.
 */
export function verifyBobgoSignature(rawBody, signatureHeader, secret) {
  if (!secret) return false
  if (!rawBody || !rawBody.length) return false
  const presented = (signatureHeader || '').toString().replace(/^sha256=/i, '').trim()
  if (!presented) return false
  const expected = createHmac('sha256', secret).update(rawBody).digest('base64')
  const a = Buffer.from(presented)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** Pull the tracking reference out of whichever field Bob Go used. Exported for testing. */
export function extractRef(body = {}) {
  return (
    body.tracking_reference ||
    body.custom_tracking_reference ||
    body.shipment_tracking_reference ||
    body.data?.tracking_reference ||
    body.shipment?.tracking_reference ||
    null
  )
}

let warnedNoSecret = false

// Verify the signature. 404 (never 401/403) on failure so an unauthorised caller
// can't even confirm the endpoint. With no secret configured we warn once and
// fall through — re-verification against Bob Go's API still protects us.
async function verifySignature(req, res, next) {
  const secret = await getSigningSecret()
  if (!secret) {
    if (!warnedNoSecret) {
      console.warn('[Bob Go Webhook] bobgo_webhook_secret is not set — webhooks are unverified (events are still re-fetched from Bob Go). Set it under Shipping → Integrations and configure the signing secret in the Bob Go portal.')
      warnedNoSecret = true
    }
    return next()
  }
  if (!verifyBobgoSignature(req.rawBody, req.get('bobgo-webhook-signature'), secret)) {
    return res.status(404).json({ ok: false })
  }
  next()
}

router.use(verifySignature)

// POST / — Bob Go pings us when a shipment changes. Body is a trigger only.
router.post('/', async (req, res) => {
  const topic = req.get('x-bobgroup-topic') || req.get('x-bobgroup-type') || 'event'
  const ref = extractRef(req.body || {})

  // Acknowledge immediately (Bob Go retries a slow handler), then process.
  res.json({ ok: true })

  if (!ref) return

  setImmediate(async () => {
    try {
      const order = await prisma.order.findFirst({ where: { trackingNumber: ref }, select: { id: true } })
      if (!order) return // not one of ours, or booked under a different reference
      const result = await syncBobgoShipment(order.id)
      console.log(`[Bob Go Webhook] ${topic} for ${ref} -> ${JSON.stringify(result)}`)
    } catch (err) {
      // A failed sync is self-healing: the next webhook or a manual sync catches
      // up. Never trust the untrusted body as a fallback.
      console.error('[Bob Go Webhook] sync failed for', ref, '-', err.message)
    }
  })
})

export default router

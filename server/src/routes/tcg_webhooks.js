/**
 * TCG Webhook Routes — /api/webhooks/tcg
 *
 * Receives shipment webhooks from The Courier Guy (Shiplogic). TCG does NOT
 * sign its webhooks — the TCG API collection documents the payloads but offers
 * no signature header or HMAC — so these are, by the courier's design,
 * unauthenticated public POSTs. They are hardened three ways:
 *
 *   1. Webhook-as-trigger (main defence). We never trust the status or events
 *      in the POST body. The body only tells us *which* shipment changed; we
 *      then re-fetch the authoritative state from TCG's API with our own API
 *      key and apply that. A forged "delivered" POST therefore does nothing —
 *      we ask TCG, and TCG tells us the real status.
 *   2. Optional shared secret. If TCG_WEBHOOK_SECRET is set, the request must
 *      present it (?token=<secret> or an X-Webhook-Token header) or it 404s
 *      before any work is done. Register the webhook URL in the TCG portal with
 *      the token appended.
 *   3. Rate limiting (webhookLimiter) so the endpoint can't be flooded.
 *
 * Shipment notes cannot be re-fetched from the tracking API, so the note route
 * fails closed (404) unless the shared secret is configured — an unauthenticated,
 * un-verifiable note is never stored. Note text that does get through is stripped
 * of markup/control characters and truncated before it is stored or shown.
 */

import { Router } from 'express'
import { timingSafeEqual } from 'crypto'
import prisma from '../lib/prisma.js'
import tcg from '../lib/couriers/tcg.js'
import { addTrackingEvent } from '../lib/logisticsService.js'
import { webhookLimiter } from '../middleware/rateLimit.js'

const router = Router()

// Cap request volume per IP first — a flood never reaches the handlers.
router.use(webhookLimiter)

let warnedNoSecret = false

// Reject the request unless it presents the configured shared secret. If no
// secret is configured we let it through (so an already-registered webhook
// keeps working) and lean on re-verification — but warn once at runtime so the
// operator knows to set TCG_WEBHOOK_SECRET for defence in depth.
function verifyWebhookSecret(req, res, next) {
  const secret = (process.env.TCG_WEBHOOK_SECRET || '').trim()
  if (!secret) {
    if (!warnedNoSecret) {
      console.warn('[TCG Webhook] TCG_WEBHOOK_SECRET is not set — webhook endpoints are unauthenticated (events are still re-verified against TCG). Set it and append ?token=<secret> to the webhook URL in the TCG portal for defence in depth.')
      warnedNoSecret = true
    }
    return next()
  }
  const presented = (req.query.token || req.get('x-webhook-token') || '').toString()
  const a = Buffer.from(presented)
  const b = Buffer.from(secret)
  const ok = a.length === b.length && timingSafeEqual(a, b)
  // 404 rather than 401 — don't confirm the endpoint exists to an unauthorised caller.
  if (!ok) return res.status(404).json({ ok: false })
  next()
}

router.use(verifyWebhookSecret)

// Routes whose authenticity cannot be re-verified against TCG's API (shipment
// notes are free text that the tracking API never returns) MUST have the shared
// secret configured — otherwise the body is both unauthenticated and
// un-verifiable, and a forged note would be stored and shown to the customer.
// verifyWebhookSecret above only *checks* a secret when one is set; this makes
// the secret mandatory for these routes, failing closed (404) when it is absent.
let warnedNoteNoSecret = false
function requireSecretConfigured(req, res, next) {
  if ((process.env.TCG_WEBHOOK_SECRET || '').trim()) return next()
  if (!warnedNoteNoSecret) {
    console.warn('[TCG Webhook] shipment-note ignored: TCG_WEBHOOK_SECRET is not set, so courier notes cannot be authenticated. Set it (and append ?token=<secret> to the webhook URL in the TCG portal) to enable notes.')
    warnedNoteNoSecret = true
  }
  // 404, not 403 — don't confirm the endpoint to an unauthorised caller.
  return res.status(404).json({ ok: false })
}

// Strip control characters and markup and cap length on any courier-supplied
// free text before we store or display it.
function cleanText(s, max = 500) {
  return String(s || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ') // control chars
    .replace(/[<>]/g, '')                    // neutralise accidental/injected markup
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

// POST /tracking-event — TCG pings us when a shipment status changes. We use it
// only as a trigger: the authoritative status and events come from TCG's API.
router.post('/tracking-event', async (req, res) => {
  try {
    const payload = req.body || {}
    const ref = payload.custom_tracking_reference || payload.short_tracking_reference
    if (!ref) return res.json({ ok: true, skipped: 'no tracking reference' })

    const order = await prisma.order.findFirst({ where: { trackingNumber: ref } })
    if (!order) return res.json({ ok: true, skipped: 'unknown tracking reference' })

    // Re-verify against TCG rather than trusting the POST body.
    let tracking
    try {
      tracking = await tcg.trackShipment(ref)
    } catch (err) {
      console.error('[TCG Webhook] re-verify failed for', ref, '-', err.message)
      // Never fall back to the untrusted payload. A later webhook or a manual
      // "Sync from TCG" will catch up.
      return res.json({ ok: true, deferred: 'tcg lookup failed' })
    }

    // trackShipment() returns [] when the shipment isn't found at TCG.
    if (!tracking || Array.isArray(tracking) || !Array.isArray(tracking.events)) {
      return res.json({ ok: true, skipped: 'not found at courier' })
    }

    // Apply any events we don't already have, oldest first so the timeline reads
    // in order. These are pure timeline rows; the order's summary status is set
    // once, authoritatively, below.
    const existing = await prisma.logisticsEvent.findMany({ where: { orderId: order.id }, select: { message: true } })
    const seen = new Set(existing.map(e => e.message))
    const ordered = tracking.events.slice().sort((a, b) => new Date(a.timestamp || 0) - new Date(b.timestamp || 0))

    let synced = 0
    for (const ev of ordered) {
      const msg = `[TCG] ${cleanText(ev.message || ev.tcgStatus || ev.status, 300)}`
      if (seen.has(msg)) continue
      seen.add(msg)
      await addTrackingEvent(order.id, {
        status: ev.status || 'IN_TRANSIT',
        message: msg,
        location: ev.location ? cleanText(ev.location, 120) : null,
        advanceOrderStatus: false,
      })
      synced++
    }

    // Authoritative summary update from TCG's current status.
    const latest = tracking.status || 'IN_TRANSIT'
    const estTo = tracking.estimatedDeliveryTo || tracking.estimatedDeliveryFrom
    await prisma.order.update({
      where: { id: order.id },
      data: {
        shippingStatus: latest,
        ...(latest === 'DELIVERED' ? { status: 'delivered' } : {}),
        ...(estTo ? { estimatedDelivery: new Date(estTo) } : {}),
      },
    })

    res.json({ ok: true, synced, status: latest, source: 'tcg-verified' })
  } catch (err) {
    console.error('[TCG Webhook] Error:', err.message)
    res.json({ ok: true, error: err.message })
  }
})

// POST /shipment-note — free-text note about a shipment. Not re-fetchable from
// the tracking API, so the note's authenticity relies on the shared secret:
// requireSecretConfigured fails the route closed unless TCG_WEBHOOK_SECRET is
// set. Text is sanitised and truncated regardless.
router.post('/shipment-note', requireSecretConfigured, async (req, res) => {
  try {
    const ref = req.body?.shipment_custom_tracking_reference
    const rawMessage = req.body?.message
    if (!ref || !rawMessage) return res.json({ ok: true, skipped: 'missing data' })

    const order = await prisma.order.findFirst({ where: { trackingNumber: ref } })
    if (!order) return res.json({ ok: true, skipped: 'unknown tracking reference' })

    const message = cleanText(rawMessage, 500)
    if (!message) return res.json({ ok: true, skipped: 'empty message' })

    await prisma.logisticsEvent.create({
      data: {
        orderId: order.id,
        status: order.shippingStatus || 'NOTE',
        message: `[TCG Note] ${message}`,
      },
    })

    res.json({ ok: true })
  } catch (err) {
    console.error('[TCG Webhook] Note error:', err.message)
    res.json({ ok: true, error: err.message })
  }
})

export default router

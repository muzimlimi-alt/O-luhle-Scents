import { Router } from 'express'
import prisma from '../lib/prisma.js'
import { getTrackingInfo } from '../lib/logisticsService.js'
import tcg from '../lib/couriers/tcg.js'
import { trackingLimiter } from '../middleware/rateLimit.js'

const router = Router()

// Enriches internal tracking info with live TCG data where available, and
// returns the payload the tracking page renders. Never throws on a courier
// failure — it falls back to the stored events. Shared by the number lookup and
// the order-number + email lookup so both speak from one code path.
async function buildTrackingResponse(info) {
  let tcgTracking = null
  if (info.courierName === 'The Courier Guy' || info.courierName === 'TCG') {
    try {
      tcgTracking = await tcg.trackShipment(info.trackingNumber)
    } catch {
      // TCG API unavailable — fall back to internal events
    }
  }

  if (!tcgTracking?.events?.length) {
    return { ...info, liveTracking: false }
  }

  // Merge TCG events with internal ones (deduplicating)
  const internalMessages = new Set(info.events.map(e => e.message))
  const newTcgEvents = tcgTracking.events
    .filter(e => !internalMessages.has(`[TCG] ${e.message || e.tcgStatus}`))
    .map(e => ({
      id: null,
      orderId: info.orderId,
      status: e.status,
      message: e.message || e.tcgStatus,
      location: e.location,
      createdAt: e.timestamp,
      source: 'tcg_live',
    }))

  // Background: sync new events into the DB
  syncTcgEvents(info.orderId, newTcgEvents).catch(() => {})

  return {
    ...info,
    shippingStatus: tcgTracking.status || info.shippingStatus,
    estimatedDeliveryFrom: tcgTracking.estimatedDeliveryFrom || null,
    estimatedDeliveryTo: tcgTracking.estimatedDeliveryTo || null,
    events: [...info.events, ...newTcgEvents].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
    liveTracking: true,
  }
}

// GET /api/tracking/:number — look up by courier tracking reference.
router.get('/:number', trackingLimiter, async (req, res, next) => {
  try {
    const info = await getTrackingInfo(req.params.number)
    if (!info) return res.status(404).json({ error: 'Tracking number not found' })
    res.json(await buildTrackingResponse(info))
  } catch (err) { next(err) }
})

// POST /api/tracking/lookup — look up a shipment by order number + email, for
// customers who don't have their tracking number. BOTH are required: order
// numbers are sequential and therefore guessable, so the email (which must match
// the one on the order) is what stops anyone from enumerating other people's
// shipments. A non-match always returns the SAME generic 404 — it never reveals
// whether the order number exists, so it can't be used as an oracle.
router.post('/lookup', trackingLimiter, async (req, res, next) => {
  try {
    const orderNumber = String(req.body?.orderNumber || '').trim()
    const email = String(req.body?.email || '').trim().toLowerCase()
    if (!orderNumber || !email) {
      return res.status(400).json({ error: 'Order number and email are both required.' })
    }
    const notFound = () => res.status(404).json({
      error: "We couldn't find an order matching those details. Check the order number and the email you used at checkout.",
    })

    const order = await prisma.order.findFirst({
      where: { orderNumber: { equals: orderNumber, mode: 'insensitive' } },
      select: { id: true, trackingNumber: true, status: true, customer: { select: { email: true } } },
    })
    // Order must exist AND the email must match the one on the order.
    if (!order || !order.customer?.email || order.customer.email.toLowerCase() !== email) {
      return notFound()
    }

    // Ownership proven but nothing to track yet — tell them plainly rather than
    // 404, since they've shown this is their order.
    if (!order.trackingNumber) {
      return res.json({
        notShippedYet: true,
        status: order.status,
        message: order.status === 'cancelled'
          ? 'This order was cancelled. Contact us if you have any questions.'
          : "This order hasn't shipped yet. We'll email you a tracking link the moment it's on its way.",
      })
    }

    const info = await getTrackingInfo(order.trackingNumber)
    if (!info) return notFound()
    res.json(await buildTrackingResponse(info))
  } catch (err) { next(err) }
})

async function syncTcgEvents(orderId, newEvents) {
  for (const event of newEvents) {
    try {
      await prisma.logisticsEvent.create({
        data: {
          orderId,
          status: event.status,
          message: `[TCG] ${event.message}`,
          location: event.location || null,
        },
      })
    } catch { /* duplicate or other error — skip */ }
  }
  if (newEvents.length > 0) {
    const latest = newEvents[0]
    const data = { shippingStatus: latest.status }
    if (latest.status === 'DELIVERED') data.status = 'delivered'
    await prisma.order.update({ where: { id: orderId }, data }).catch(() => {})
  }
}

export default router

import { Router } from 'express'
import prisma from '../lib/prisma.js'
import { getTrackingInfo } from '../lib/logisticsService.js'
import tcg from '../lib/couriers/tcg.js'
import { trackingLimiter } from '../middleware/rateLimit.js'

const router = Router()

// GET /api/tracking/:number
router.get('/:number', trackingLimiter, async (req, res, next) => {
  try {
    const info = await getTrackingInfo(req.params.number)
    if (!info) return res.status(404).json({ error: 'Tracking number not found' })

    // If this order uses TCG, try to fetch live tracking data
    let tcgTracking = null
    if (info.courierName === 'The Courier Guy' || info.courierName === 'TCG') {
      try {
        tcgTracking = await tcg.trackShipment(info.trackingNumber)
      } catch {
        // TCG API unavailable — fall back to internal events
      }
    }

    if (tcgTracking?.events?.length) {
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

      res.json({
        ...info,
        shippingStatus: tcgTracking.status || info.shippingStatus,
        estimatedDeliveryFrom: tcgTracking.estimatedDeliveryFrom || null,
        estimatedDeliveryTo: tcgTracking.estimatedDeliveryTo || null,
        events: [
          ...info.events,
          ...newTcgEvents,
        ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
        liveTracking: true,
      })
    } else {
      res.json({ ...info, liveTracking: false })
    }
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

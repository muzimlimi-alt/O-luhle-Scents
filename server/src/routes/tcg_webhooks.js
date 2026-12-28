/**
 * TCG Webhook Routes — /api/webhooks/tcg
 *
 * Receives tracking event webhooks from The Courier Guy.
 * Subscribe to these at Settings → Webhook subscriptions in TCG's portal.
 *
 * No auth middleware — TCG sends unauthenticated POSTs. We validate by
 * matching the tracking reference to an existing order.
 */

import { Router } from 'express'
import prisma from '../lib/prisma.js'
import { addTrackingEvent } from '../lib/logisticsService.js'

const router = Router()

const TCG_STATUS_MAP = {
  'submitted': 'PENDING',
  'collection-assigned': 'PENDING',
  'collection-accepted': 'PENDING',
  'collected': 'PICKED_UP',
  'at-hub': 'IN_TRANSIT',
  'in-transit': 'IN_TRANSIT',
  'manifested': 'IN_TRANSIT',
  'at-destination-hub': 'IN_TRANSIT',
  'out-for-delivery': 'OUT_FOR_DELIVERY',
  'delivery-assigned': 'OUT_FOR_DELIVERY',
  'delivered': 'DELIVERED',
  'collected-from-locker': 'DELIVERED',
  'collected-from-counter': 'DELIVERED',
  'cancelled': 'CANCELLED',
  'returned-to-sender': 'RETURNED',
  'delivery-failed-attempt': 'DELIVERY_FAILED',
  'delivery-exception': 'DELIVERY_FAILED',
}

function mapStatus(tcgStatus) {
  return TCG_STATUS_MAP[tcgStatus] || 'IN_TRANSIT'
}

// POST /tracking-event — TCG sends this when a shipment status changes
router.post('/tracking-event', async (req, res) => {
  try {
    const payload = req.body
    const ref = payload.custom_tracking_reference || payload.short_tracking_reference
    if (!ref) return res.status(200).json({ ok: true, skipped: 'no tracking reference' })

    const order = await prisma.order.findFirst({ where: { trackingNumber: ref } })
    if (!order) return res.status(200).json({ ok: true, skipped: 'unknown tracking reference' })

    const events = payload.tracking_events || []
    const existing = await prisma.logisticsEvent.findMany({
      where: { orderId: order.id },
      select: { message: true },
    })
    const existingMessages = new Set(existing.map(e => e.message))

    let synced = 0
    for (const event of events) {
      const msg = `[TCG] ${event.message || event.status}`
      if (existingMessages.has(msg)) continue

      await addTrackingEvent(order.id, {
        status: mapStatus(event.status),
        message: msg,
        location: event.location || null,
        advanceOrderStatus: true,
      })
      synced++
    }

    const latestStatus = payload.status
    if (latestStatus) {
      const mapped = mapStatus(latestStatus)
      await prisma.order.update({
        where: { id: order.id },
        data: {
          shippingStatus: mapped,
          ...(mapped === 'DELIVERED' ? { status: 'delivered' } : {}),
          ...(payload.estimated_delivery_from ? { estimatedDelivery: new Date(payload.estimated_delivery_to || payload.estimated_delivery_from) } : {}),
        },
      })
    }

    res.json({ ok: true, synced })
  } catch (err) {
    console.error('[TCG Webhook] Error:', err.message)
    res.status(200).json({ ok: true, error: err.message })
  }
})

// POST /shipment-note — TCG sends notes about shipments
router.post('/shipment-note', async (req, res) => {
  try {
    const { shipment_custom_tracking_reference, message } = req.body
    if (!shipment_custom_tracking_reference || !message) {
      return res.status(200).json({ ok: true, skipped: 'missing data' })
    }

    const order = await prisma.order.findFirst({
      where: { trackingNumber: shipment_custom_tracking_reference },
    })
    if (!order) return res.status(200).json({ ok: true, skipped: 'unknown tracking reference' })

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
    res.status(200).json({ ok: true, error: err.message })
  }
})

export default router

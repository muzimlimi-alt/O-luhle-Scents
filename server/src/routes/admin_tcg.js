/**
 * Admin TCG (The Courier Guy) Routes — /api/admin/tcg
 *
 * Provides admin endpoints for:
 *   POST   /rates          — Get live TCG rates for an order
 *   POST   /shipments      — Create a TCG shipment from an order
 *   GET    /shipments/:ref — Get TCG shipment details
 *   POST   /shipments/:ref/cancel — Cancel a TCG shipment
 *   GET    /shipments/:id/label   — Get waybill PDF URL
 *   POST   /track/:ref     — Fetch live tracking and sync to LogisticsEvents
 */

import { Router } from 'express'
import prisma from '../lib/prisma.js'
import { requirePerm } from '../middleware/auth.js'
import tcg from '../lib/couriers/tcg.js'
import { addTrackingEvent } from '../lib/logisticsService.js'
import { sendOrderDispatched } from '../utils/email.js'
import { sendWhatsAppNotification } from '../lib/invoiceService.js'

const router = Router()

async function getCollectionAddress() {
  const point = await prisma.collectionPoint.findFirst({
    where: { active: true },
    orderBy: { createdAt: 'asc' },
  })
  if (point) {
    return {
      type: 'business',
      company: 'TOCA',
      street: point.addressLine1 + (point.addressLine2 ? `, ${point.addressLine2}` : ''),
      city: point.city,
      province: point.province,
      postalCode: point.postalCode,
      country: 'ZA',
    }
  }
  const wh = (await prisma.globalSetting.findUnique({ where: { key: 'WAREHOUSE_ADDRESS' } }))?.value
  if (wh) {
    return { type: 'business', company: 'TOCA', street: wh, city: '', province: '', postalCode: '', country: 'ZA' }
  }
  throw Object.assign(
    new Error('No collection address configured — add a Collection Point or set a Warehouse Address in Shipping → General'),
    { status: 503 }
  )
}

async function getCollectionContact() {
  // The courier rejects a shipment whose collection_contact has neither a valid
  // email nor mobile number, so fall through the available sources: the active
  // collection point's own phone first, then the store/business settings.
  const get = async (k) => (await prisma.globalSetting.findUnique({ where: { key: k } }))?.value?.trim() || ''
  const point = await prisma.collectionPoint.findFirst({ where: { active: true }, orderBy: { createdAt: 'asc' } })
  const phone = point?.phone?.trim() || await get('store_phone') || await get('business_phone') || ''
  const email = await get('store_email') || await get('business_email') || ''
  return { name: 'TOCA Fulfillment', phone, email }
}

// POST /rates — Get TCG shipping rates for a destination
router.post('/rates', requirePerm('shipping', 'read'), async (req, res, next) => {
  try {
    const { deliveryAddress, parcels, declaredValue } = req.body
    if (!deliveryAddress) return res.status(400).json({ error: 'deliveryAddress is required' })

    const collectionAddress = await getCollectionAddress()
    const rates = await tcg.getRates({
      collectionAddress,
      deliveryAddress,
      parcels: parcels || [{ description: 'Fragrance products', weightGrams: 500, lengthMm: 200, widthMm: 150, heightMm: 100 }],
      declaredValue,
    })

    res.json({ rates })
  } catch (err) {
    if (err.status === 503 || err.message?.includes('not configured')) return res.status(503).json({ error: err.message })
    next(err)
  }
})

// POST /shipments — Create a TCG shipment from an order
router.post('/shipments', requirePerm('shipping', 'write'), async (req, res, next) => {
  try {
    const { orderId, serviceLevelCode, specialInstructions, declaredValue } = req.body
    if (!orderId) return res.status(400).json({ error: 'orderId is required' })

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        shippingAddress: true,
        customer: true,
        items: { include: { variant: true } },
      },
    })
    if (!order) return res.status(404).json({ error: 'Order not found' })
    if (!order.shippingAddress) return res.status(400).json({ error: 'Order has no shipping address' })

    const collectionAddress = await getCollectionAddress()
    const collectionContact = await getCollectionContact()

    const parcels = [{
      description: `Order ${order.orderNumber}`,
      weightGrams: order.items.reduce((sum, i) => {
        const w = i.variant?.weightGrams || 500
        return sum + w * i.quantity
      }, 0),
      lengthMm: 300,
      widthMm: 200,
      heightMm: 150,
    }]

    const addr = order.shippingAddress
    const deliveryAddress = {
      type: 'residential',
      street: addr.street || '',
      city: addr.city || '',
      province: addr.province || '',
      postalCode: addr.postalCode || '',
      country: addr.country || 'ZA',
    }

    const deliveryContact = {
      name: order.customer?.name?.trim() || order.customer?.email?.split('@')[0] || 'Customer',
      email: order.customer?.email || '',
      phone: order.customer?.phone || '',
    }

    const result = await tcg.createShipment({
      collectionAddress,
      collectionContact,
      deliveryAddress,
      deliveryContact,
      parcels,
      serviceLevelCode: serviceLevelCode || 'ECO',
      customerReference: order.orderNumber,
      specialInstructions,
      declaredValue: declaredValue || Number(order.totalAmount) || undefined,
    })

    // Update the order with TCG tracking info
    const tcgMethod = await prisma.shippingMethod.findFirst({ where: { carrier: 'TCG', active: true } })
    await prisma.order.update({
      where: { id: orderId },
      data: {
        trackingNumber: result.trackingNumber,
        courierName: 'The Courier Guy',
        shippingStatus: 'SHIPPED',
        shippedAt: new Date(),
        status: 'shipped',
        estimatedDelivery: result.estimatedDeliveryTo ? new Date(result.estimatedDeliveryTo) : null,
        ...(tcgMethod ? { shippingMethodId: tcgMethod.id } : {}),
      },
    })

    await prisma.logisticsEvent.create({
      data: {
        orderId,
        status: 'SHIPPED',
        message: `TCG shipment created. Tracking: ${result.trackingNumber}`,
        location: 'TOCA Fulfillment Center',
      },
    })

    await prisma.auditLog.create({
      data: {
        adminUserId: req.adminId,
        action: 'CREATE_TCG_SHIPMENT',
        entity: 'Order',
        entityId: orderId,
        details: { trackingNumber: result.trackingNumber, shipmentId: result.shipmentId, serviceLevelCode },
      },
    })

    // Notify the customer their order has shipped — the SAME transactional
    // dispatch email + WhatsApp the manual fulfil path sends (orders.js), so
    // account, email and tracking page all speak from one order record. Guarded
    // on the pre-booking status (captured in `order` above, before the update)
    // so re-opening the dispatch drawer or re-syncing an already-shipped order
    // can't fire a duplicate, and wrapped so a notification failure can never
    // undo a shipment that is already booked and persisted.
    if (order.status !== 'shipped') {
      try {
        await sendWhatsAppNotification(orderId, 'SHIPPED')
        await sendOrderDispatched(orderId)
      } catch (notifyErr) {
        console.error('[TCG] dispatch notification failed for', orderId, '-', notifyErr.message)
      }
    }

    res.json({
      trackingNumber: result.trackingNumber,
      shipmentId: result.shipmentId,
      status: result.status,
      estimatedDeliveryFrom: result.estimatedDeliveryFrom,
      estimatedDeliveryTo: result.estimatedDeliveryTo,
      rate: result.rate,
    })
  } catch (err) {
    if (err.status === 400 || err.message?.includes('not configured')) {
      return res.status(err.status || 503).json({ error: err.message })
    }
    next(err)
  }
})

// GET /shipments/:ref — Get TCG shipment info
router.get('/shipments/:ref', requirePerm('shipping', 'read'), async (req, res, next) => {
  try {
    const shipment = await tcg.getShipment(req.params.ref)
    if (!shipment) return res.status(404).json({ error: 'Shipment not found' })
    res.json(shipment)
  } catch (err) { next(err) }
})

// POST /shipments/:ref/cancel — Cancel a TCG shipment
router.post('/shipments/:ref/cancel', requirePerm('shipping', 'write'), async (req, res, next) => {
  try {
    await tcg.cancelShipment(req.params.ref)

    const order = await prisma.order.findFirst({ where: { trackingNumber: req.params.ref } })
    if (order) {
      await prisma.order.update({
        where: { id: order.id },
        data: { shippingStatus: 'CANCELLED' },
      })
      await prisma.logisticsEvent.create({
        data: {
          orderId: order.id,
          status: 'CANCELLED',
          message: 'TCG shipment cancelled',
        },
      })
      await prisma.auditLog.create({
        data: {
          adminUserId: req.adminId,
          action: 'CANCEL_TCG_SHIPMENT',
          entity: 'Order',
          entityId: order.id,
          details: { trackingNumber: req.params.ref },
        },
      })
    }

    res.json({ ok: true })
  } catch (err) { next(err) }
})

// GET /shipments/:id/label — Get waybill PDF URL
router.get('/shipments/:id/label', requirePerm('shipping', 'read'), async (req, res, next) => {
  try {
    const result = await tcg.getLabel(req.params.id)
    res.json(result)
  } catch (err) { next(err) }
})

// POST /track/:ref — Sync live TCG tracking events into LogisticsEvents
router.post('/track/:ref', requirePerm('shipping', 'read'), async (req, res, next) => {
  try {
    const tracking = await tcg.trackShipment(req.params.ref)
    if (!tracking?.events?.length) return res.json({ synced: 0 })

    const order = await prisma.order.findFirst({
      where: { trackingNumber: req.params.ref },
      include: { logisticsEvents: true },
    })
    if (!order) return res.status(404).json({ error: 'No order found for this tracking reference' })

    const existingMessages = new Set(order.logisticsEvents.map(e => e.message))
    let synced = 0

    for (const event of tracking.events) {
      const msg = `[TCG] ${event.message || event.tcgStatus}`
      if (existingMessages.has(msg)) continue

      await addTrackingEvent(order.id, {
        status: event.status,
        message: msg,
        location: event.location,
        advanceOrderStatus: true,
      })
      synced++
    }

    if (tracking.status && tracking.status !== order.shippingStatus) {
      await prisma.order.update({
        where: { id: order.id },
        data: {
          shippingStatus: tracking.status,
          ...(tracking.status === 'DELIVERED' ? { status: 'delivered' } : {}),
          ...(tracking.estimatedDeliveryTo ? { estimatedDelivery: new Date(tracking.estimatedDeliveryTo) } : {}),
        },
      })
    }

    res.json({ synced, currentStatus: tracking.status, tcgStatus: tracking.tcgStatus })
  } catch (err) { next(err) }
})

// Router-level error translator. Errors thrown while talking to The Courier Guy
// carry TCG's own HTTP status (see tcgFetch, which sets `tcgResponse`). Without
// this, an upstream TCG 401/403 (a bad or rejected API key) would propagate as a
// TOCA 401/403 — and the admin dashboard reads any 401 as "your session expired"
// and force-logs-out the admin. A courier auth/config failure is a gateway
// problem, never the admin's own session, so remap it to a clear 502/4xx.
router.use((err, req, res, next) => {
  if (err && err.tcgResponse !== undefined) {
    const s = err.status
    if (s === 401 || s === 403) {
      return res.status(502).json({
        error: 'The Courier Guy rejected the API key. Check the key under Shipping → Integrations.',
      })
    }
    if (s === 400 || s === 404 || s === 422) {
      return res.status(s).json({ error: err.message || 'The Courier Guy could not process this request.' })
    }
    return res.status(502).json({ error: 'The Courier Guy service is unavailable. Please try again shortly.' })
  }
  next(err)
})

export default router

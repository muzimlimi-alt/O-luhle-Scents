/**
 * MANUAL courier provider — no API, admin fulfils orders by hand.
 * getRates returns nothing (rates come from the ShippingMethod pricing model).
 * createWaybill records what the admin entered manually.
 * trackShipment reads from LogisticsEvent table.
 */

import prisma from '../prisma.js'

export default {
  async getRates() {
    // Manual fulfilment has no live rate API
    return []
  },

  async createWaybill({ orderId, trackingNumber, courierName }) {
    // Just update the Order — the waybill is printed externally
    await prisma.order.update({
      where: { id: orderId },
      data: {
        trackingNumber,
        courierName: courierName || 'Manual',
        shippingStatus: 'PICKED_UP',
        shippedAt: new Date(),
      },
    })
    return { trackingNumber, label: null, courierRef: null }
  },

  async trackShipment(trackingNumber) {
    const order = await prisma.order.findFirst({
      where: { trackingNumber },
      include: { logisticsEvents: { orderBy: { createdAt: 'desc' } } },
    })
    if (!order) return []
    return order.logisticsEvents.map(e => ({
      status: e.status,
      message: e.message,
      location: e.location,
      timestamp: e.createdAt,
    }))
  },
}

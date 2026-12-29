/**
 * TOCA — Shipment Exception detection
 *
 * A COMPUTED, live view over existing order + logistics data. There is no
 * "exceptions" table: an exception exists only while its underlying condition
 * holds, so the queue is always accurate and self-clears the moment the issue
 * is fixed (tracking synced, email resent, shipment cancelled, …). Resolution
 * happens by acting on the order — reusing the order drawer's existing actions —
 * not by dismissing a row.
 *
 * Detection is courier-agnostic and makes NO external courier calls: it reads
 * only what TOCA already persists (order status, shippingStatus, trackingNumber,
 * dispatch-email status, and the LogisticsEvent trail). Grouped one row per
 * order, each carrying the one or more issues found, ranked worst-first.
 */
import prisma from './prisma.js'

const SEVERITY_RANK = { high: 3, medium: 2, low: 1 }

// In-transit shipping statuses where a lack of movement is suspicious.
const ACTIVE_TRANSIT = ['PICKED_UP', 'SHIPPED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY']

const HOUR = 1000 * 60 * 60
const hoursSince = (date) => (date ? Math.floor((Date.now() - new Date(date).getTime()) / HOUR) : null)
const daysSince = (date) => (date ? Math.floor((Date.now() - new Date(date).getTime()) / (HOUR * 24)) : null)

/**
 * @param {object} opts
 * @param {number} [opts.fulfilMaxHours=48] Paid orders older than this with no
 *        shipment are flagged as awaiting fulfilment.
 * @param {number} [opts.staleDays=5] In-transit shipments with no new event in
 *        this many days are flagged as stalled.
 * @returns {Promise<{ exceptions: object[], summary: object, thresholds: object }>}
 */
export async function detectShipmentExceptions({ fulfilMaxHours = 48, staleDays = 5 } = {}) {
  const byOrder = new Map()

  // Accumulate an issue against an order, carrying the order's display fields.
  const flag = (order, issue) => {
    let entry = byOrder.get(order.id)
    if (!entry) {
      const lastEventAt = order.logisticsEvents?.[0]?.createdAt || null
      entry = {
        orderId: order.id,
        orderNumber: order.orderNumber,
        customerName: order.customer?.name || null,
        status: order.status,
        paymentStatus: order.paymentStatus,
        shippingStatus: order.shippingStatus || null,
        courierName: order.courierName || null,
        trackingNumber: order.trackingNumber || null,
        createdAt: order.createdAt,
        shippedAt: order.shippedAt || null,
        lastEventAt,
        // Last shipment-relevant signal, for "time since update". Deliberately
        // NOT order.updatedAt (which bumps on any unrelated edit and would reset
        // the clock); createdAt is the stable floor — how long it has waited.
        lastUpdateAt: lastEventAt || order.shippedAt || order.createdAt,
        issues: [],
      }
      byOrder.set(order.id, entry)
    }
    entry.issues.push(issue)
    return entry
  }

  const baseOrderFields = {
    id: true, orderNumber: true, status: true, paymentStatus: true,
    shippingStatus: true, courierName: true, trackingNumber: true,
    createdAt: true, updatedAt: true, shippedAt: true,
    customer: { select: { name: true } },
  }

  // 1. Paid, but no shipment booked after the fulfilment window. (paid/processing
  //    only — never cancelled/shipped/delivered.)
  const awaiting = await prisma.order.findMany({
    where: { paymentStatus: 'paid', status: { in: ['paid', 'processing'] }, trackingNumber: null },
    select: baseOrderFields,
  })
  for (const o of awaiting) {
    const hrs = hoursSince(o.createdAt)
    if (hrs !== null && hrs >= fulfilMaxHours) {
      const days = daysSince(o.createdAt)
      flag(o, {
        type: 'AWAITING_FULFILMENT',
        severity: days >= 5 ? 'high' : 'medium',
        label: 'Awaiting fulfilment',
        detail: `Paid ${describeAge(hrs)} ago with no shipment booked yet.`,
        recommendedAction: 'Book a shipment for this paid order.',
      })
    }
  }

  // 2. Marked shipped but carrying no tracking number.
  const shippedNoTrack = await prisma.order.findMany({
    where: { status: 'shipped', trackingNumber: null },
    select: baseOrderFields,
  })
  for (const o of shippedNoTrack) {
    flag(o, {
      type: 'SHIPPED_NO_TRACKING',
      severity: 'high',
      label: 'Shipped without tracking',
      detail: 'Order is marked shipped but has no tracking number — the customer cannot track it.',
      recommendedAction: 'Add a tracking number or rebook the shipment.',
    })
  }

  // 3. In transit but no courier movement for a while.
  const inTransit = await prisma.order.findMany({
    where: { shippingStatus: { in: ACTIVE_TRANSIT }, status: { notIn: ['cancelled', 'delivered'] } },
    select: { ...baseOrderFields, logisticsEvents: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } } },
  })
  for (const o of inTransit) {
    const last = o.logisticsEvents?.[0]?.createdAt || o.shippedAt || o.updatedAt
    const days = daysSince(last)
    if (days !== null && days >= staleDays) {
      flag(o, {
        type: 'STALE_IN_TRANSIT',
        severity: 'high',
        label: 'Stalled in transit',
        detail: `No courier movement in ${days} day${days === 1 ? '' : 's'} (status ${o.shippingStatus}).`,
        recommendedAction: 'Sync from the courier, then chase the courier if still stalled.',
      })
    }
  }

  // 4 & 5. Failed delivery / returned to sender.
  const failedOrReturned = await prisma.order.findMany({
    where: { shippingStatus: { in: ['DELIVERY_FAILED', 'RETURNED'] }, status: { not: 'cancelled' } },
    select: { ...baseOrderFields, logisticsEvents: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } } },
  })
  for (const o of failedOrReturned) {
    if (o.shippingStatus === 'DELIVERY_FAILED') {
      flag(o, {
        type: 'DELIVERY_FAILED',
        severity: 'high',
        label: 'Delivery failed',
        detail: 'A delivery attempt was unsuccessful.',
        recommendedAction: 'Contact the customer to confirm the address, then rebook delivery.',
      })
    } else {
      flag(o, {
        type: 'RETURNED',
        severity: 'high',
        label: 'Returned to sender',
        detail: 'The shipment was returned to sender.',
        recommendedAction: 'Arrange re-delivery or process a refund.',
      })
    }
  }

  // 6. The dispatch notification email failed (ties into dispatch-email tracking).
  const emailFailed = await prisma.order.findMany({
    where: { dispatchEmailStatus: 'FAILED', status: { not: 'cancelled' } },
    select: { ...baseOrderFields, dispatchEmailError: true, dispatchEmailAt: true },
  })
  for (const o of emailFailed) {
    flag(o, {
      type: 'DISPATCH_EMAIL_FAILED',
      severity: 'low',
      label: 'Dispatch email failed',
      detail: o.dispatchEmailError
        ? `The “order on its way” email failed: ${o.dispatchEmailError}`
        : 'The “order on its way” email failed to send.',
      recommendedAction: 'Resend the dispatch email from the order.',
    })
  }

  // Rank: worst severity first, then longest-waiting first.
  const exceptions = [...byOrder.values()].map((e) => {
    const worst = e.issues.reduce((w, i) => (SEVERITY_RANK[i.severity] > SEVERITY_RANK[w] ? i.severity : w), 'low')
    return { ...e, worstSeverity: worst, hoursSinceLastUpdate: hoursSince(e.lastUpdateAt) }
  })
  exceptions.sort((a, b) => {
    const s = SEVERITY_RANK[b.worstSeverity] - SEVERITY_RANK[a.worstSeverity]
    if (s !== 0) return s
    return new Date(a.lastUpdateAt) - new Date(b.lastUpdateAt) // oldest update first
  })

  const summary = {
    total: exceptions.length,
    high: exceptions.filter((e) => e.worstSeverity === 'high').length,
    medium: exceptions.filter((e) => e.worstSeverity === 'medium').length,
    low: exceptions.filter((e) => e.worstSeverity === 'low').length,
  }

  return { exceptions, summary, thresholds: { fulfilMaxHours, staleDays } }
}

function describeAge(hours) {
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'}`
  const days = Math.floor(hours / 24)
  return `${days} day${days === 1 ? '' : 's'}`
}

export default { detectShipmentExceptions }

/**
 * Provider-neutral dispatch service.
 *
 * One place that knows how to quote, book, track, label and cancel a shipment
 * regardless of courier. The Orders dispatch drawer and the
 * /api/admin/shipping/{rates,shipments,...} routes call this; the courier
 * adapters (tcg.js, bobgo.js) stay untouched behind it.
 *
 * Shipment data has no dedicated table — it lives on the Order row
 * (trackingNumber / courierName / shippingStatus / shippedAt /
 * estimatedDelivery) plus a rich `shippingSnapshot.dispatch` sub-object this
 * service writes (merged, never clobbering the order-time pricing snapshot) and
 * a LogisticsEvent trail. No migration is required.
 *
 * TCG booking is synchronous and treated as confirmed on success. Bob Go
 * booking is ASYNC: an accepted submission is NOT a confirmed shipment, so a
 * Bob Go booking that is not yet `confirmed` is persisted as BOOKING_PENDING —
 * the order is not marked shipped and the dispatch email is withheld until the
 * provider's authoritative status says the carrier accepted it
 * (refreshShipmentStatus).
 */

import prisma from './prisma.js'
import tcg from './couriers/tcg.js'
import bobgo from './couriers/bobgo.js'
import aramex from './couriers/aramex.js'
import { getCollectionAddress, getCollectionContact } from './shippingOrigin.js'
import { addTrackingEvent } from './logisticsService.js'
import { sendOrderDispatched } from '../utils/email.js'
import { sendWhatsAppNotification } from './invoiceService.js'

export const PROVIDERS = {
  TCG: { code: 'TCG', name: 'The Courier Guy', adapter: tcg, async: false, defaultService: 'ECO' },
  BOBGO: { code: 'BOBGO', name: 'Bob Go', adapter: bobgo, async: true, defaultService: null },
  ARAMEX: { code: 'ARAMEX', name: 'Aramex', adapter: aramex, async: false, defaultService: 'ONP' },
}

const DEFAULT_PARCEL = { description: 'Fragrance products', weightGrams: 500, lengthMm: 200, widthMm: 150, heightMm: 100 }

function orderInclude() {
  return { shippingAddress: true, customer: true, items: { include: { variant: true } } }
}

async function loadOrder(orderId) {
  return prisma.order.findUnique({ where: { id: orderId }, include: orderInclude() })
}

/** Build the delivery address / contact / parcel payload shared by every provider. */
function buildShipmentContext(order) {
  const addr = order.shippingAddress
  const parcels = [{
    description: `Order ${order.orderNumber}`,
    weightGrams: order.items.reduce((sum, i) => sum + (i.variant?.weightGrams || 500) * i.quantity, 0) || DEFAULT_PARCEL.weightGrams,
    lengthMm: 300,
    widthMm: 200,
    heightMm: 150,
  }]
  const deliveryAddress = {
    type: 'residential',
    street: addr.street || '',
    street_address: addr.street || '',
    local_area: addr.suburb || addr.city || '',
    city: addr.city || '',
    province: addr.province || '',
    zone: addr.province || '',
    postalCode: addr.postalCode || '',
    code: addr.postalCode || '',
    country: addr.country || 'ZA',
  }
  const deliveryContact = {
    name: order.customer?.name?.trim() || order.customer?.email?.split('@')[0] || 'Customer',
    email: order.customer?.email || '',
    phone: order.customer?.phone || '',
  }
  const declaredValue = Number(order.totalAmount) || undefined
  return { parcels, deliveryAddress, deliveryContact, declaredValue }
}

/** Which provider a (possibly pre-existing) order shipped with. */
export function providerForOrder(order) {
  const snap = order?.shippingSnapshot
  const fromSnap = snap && typeof snap === 'object' ? snap.dispatch?.provider : null
  if (fromSnap && PROVIDERS[fromSnap]) return fromSnap
  // Legacy orders booked before the dispatch snapshot existed.
  const courier = (order?.courierName || '').toLowerCase()
  if (courier.includes('bob go') || courier.includes('bobgo')) return 'BOBGO'
  if (courier.includes('aramex')) return 'ARAMEX'
  if (courier.includes('courier guy') || courier.includes('tcg')) return 'TCG'
  return 'TCG'
}

function dispatchSnapshot(order) {
  const snap = order?.shippingSnapshot
  return snap && typeof snap === 'object' ? (snap.dispatch || null) : null
}

/** Merge a dispatch sub-object into shippingSnapshot without losing pricing data. */
function mergeDispatch(order, dispatch) {
  const base = order.shippingSnapshot && typeof order.shippingSnapshot === 'object' ? order.shippingSnapshot : {}
  return { ...base, dispatch: { ...(base.dispatch || {}), ...dispatch } }
}

function cleanProviderError(err) {
  const s = err?.status
  if (s === 401 || s === 403) return 'Provider rejected the API key. Check it under Shipping → Integrations.'
  if (err?.message?.includes('not configured')) return err.message
  // Adapter messages are shaped "TCG API 400: ..." / "Bob Go API 400: ..." and
  // carry no credentials — safe to surface, trimmed.
  return (err?.message || 'Provider unavailable').slice(0, 300)
}

// ── Rates ──────────────────────────────────────────────────────────────────────

function normalizeRate(providerCode, r, quotedAt) {
  const meta = PROVIDERS[providerCode]
  const carrier = r.providerName || meta.name
  const price = Number(r.price) || 0
  return {
    id: `${providerCode}:${r.serviceLevelCode || r.service || ''}:${r.providerSlug || ''}`,
    provider: providerCode,
    providerName: meta.name,
    carrier,
    service: r.service || r.serviceLevelCode || 'Standard',
    serviceLevelCode: r.serviceLevelCode || null,
    price,
    currency: 'ZAR',
    minDays: r.minDays ?? null,
    maxDays: r.maxDays ?? null,
    rateId: r.rateId ?? null,
    providerSlug: r.providerSlug ?? null,
    bookable: price > 0,
    warning: price > 0 ? null : 'No price returned — not bookable.',
    quotedAt,
  }
}

/**
 * Quote every configured provider for an order, independently. A provider that
 * fails or is unconfigured is reported in `providers[]` but never blocks the
 * others. Rates come back cheapest-first across all providers.
 */
export async function getRatesForOrder(orderId) {
  const order = await loadOrder(orderId)
  if (!order) throw Object.assign(new Error('Order not found'), { status: 404 })
  if (!order.shippingAddress) throw Object.assign(new Error('Order has no shipping address'), { status: 400 })

  const collectionAddress = await getCollectionAddress()
  const { parcels, deliveryAddress, declaredValue } = buildShipmentContext(order)
  const quotedAt = new Date().toISOString()

  const providers = []
  const rates = []

  await Promise.all(Object.values(PROVIDERS).map(async (meta) => {
    try {
      const raw = await meta.adapter.getRates({ collectionAddress, deliveryAddress, parcels, declaredValue })
      const list = (raw || []).map((r) => normalizeRate(meta.code, r, quotedAt))
      rates.push(...list)
      providers.push({ code: meta.code, name: meta.name, configured: true, ok: true, rateCount: list.length, error: null })
    } catch (err) {
      const configured = !err?.message?.includes('not configured')
      providers.push({ code: meta.code, name: meta.name, configured, ok: false, rateCount: 0, error: cleanProviderError(err) })
    }
  }))

  rates.sort((a, b) => a.price - b.price)
  return { rates, providers, quotedAt }
}

// ── Booking ──────────────────────────────────────────────────────────────────

const ACTIVE_SHIPMENT_STATES = new Set(['BOOKING_PENDING', 'SHIPPED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED'])

// Explicit Bob Go submission/shipment statuses that mean the booking will NOT
// proceed. Everything NOT in this set (pending-rates, pending-provider,
// processing, submitted, …) is treated as still-pending, never failed — a
// booking is only failed when the provider says so, never merely because its
// status is one we have not enumerated. "Do not assume a timeout (or an
// unfamiliar in-flight status) means the carrier booking failed."
const FAILURE_SUBMISSION = new Set([
  'failed', 'error', 'rejected', 'cancelled', 'canceled',
  'failed-collection', 'cancelled-by-courier', 'returned-to-sender',
])

/**
 * Classify a provider createShipment result into a booking state. Pure &
 * exported for testing. The guard that matters: a provider ACCEPTING a
 * submission (Bob Go) is NOT confirmation — only `result.confirmed` (set by the
 * adapter when submission_status === 'success' and the status is not a failure)
 * confirms a shipment. An in-flight/unknown async submission is PENDING; only an
 * explicitly failed submission status is FAILED.
 */
export function classifyBooking(result) {
  const confirmed = !!result?.confirmed
  const sub = (result?.submissionStatus || '').toLowerCase()
  const failed = !confirmed && FAILURE_SUBMISSION.has(sub)
  return { confirmed, failed, bookingState: confirmed ? 'CONFIRMED' : failed ? 'FAILED' : 'BOOKING_PENDING' }
}

/**
 * Book a shipment through the explicitly selected provider.
 * @param {{orderId, provider, serviceLevelCode, providerSlug, rateId, specialInstructions, declaredValue, adminId}} args
 */
export async function bookShipment({ orderId, provider, serviceLevelCode, providerSlug, rateId, specialInstructions, declaredValue, adminId }) {
  const meta = PROVIDERS[provider]
  if (!meta) throw Object.assign(new Error(`Unknown provider "${provider}"`), { status: 400 })

  const order = await loadOrder(orderId)
  if (!order) throw Object.assign(new Error('Order not found'), { status: 404 })
  if (!order.shippingAddress) throw Object.assign(new Error('Order has no shipping address'), { status: 400 })

  // Duplicate-booking guard: never book a second shipment over an active one.
  // A failed/cancelled previous attempt may be re-booked.
  if (order.trackingNumber && ACTIVE_SHIPMENT_STATES.has(order.shippingStatus)) {
    throw Object.assign(
      new Error(`Order already has an active shipment (${order.shippingStatus}). Cancel it before re-booking.`),
      { status: 409 }
    )
  }

  const collectionAddress = await getCollectionAddress()
  const collectionContact = await getCollectionContact()
  const { parcels, deliveryAddress, deliveryContact, declaredValue: ctxValue } = buildShipmentContext(order)
  const value = declaredValue || ctxValue

  const priorStatus = order.status
  let result

  if (provider === 'BOBGO') {
    result = await bobgo.createShipment({
      collectionAddress, collectionContact, deliveryAddress, deliveryContact, parcels,
      serviceLevelCode, providerSlug,
      selectedRateRequestId: rateId || undefined,
      customerReference: order.orderNumber,
      specialInstructions,
      declaredValue: value,
    })
    // Bob Go is ASYNC — normalizeShipment sets `confirmed` from submission_status.
  } else {
    // TCG and Aramex are synchronous — a successful SubmitWaybill/createShipment
    // response is a booked waybill. Both share the same adapter call shape.
    result = await meta.adapter.createShipment({
      collectionAddress, collectionContact, deliveryAddress, deliveryContact, parcels,
      serviceLevelCode: serviceLevelCode || meta.defaultService,
      customerReference: order.orderNumber,
      specialInstructions,
      declaredValue: value,
    })
    if (result.confirmed === undefined) result.confirmed = true
  }

  const { confirmed, failed, bookingState } = classifyBooking(result)

  const courierName = meta.name
  const trackingReference = result.trackingNumber || null

  const dispatch = {
    provider,
    carrier: result.providerSlug || meta.name,
    serviceLevelCode: serviceLevelCode || meta.defaultService || null,
    serviceName: result.service || null,
    quotedRate: result.rate != null ? Number(result.rate) : null,
    currency: 'ZAR',
    rateId: rateId || null,
    providerSlug: result.providerSlug || providerSlug || null,
    providerShipmentId: result.shipmentId || null,
    trackingReference,
    labelUrl: result.labelUrl || null,
    bookingState,
    submissionStatus: result.submissionStatus || null,
    providerStatus: result.bobgoStatus || result.status || null,
    bookedAt: new Date().toISOString(),
    bookedBy: adminId || null,
  }

  // Persist. A confirmed shipment advances the order; a pending async booking is
  // recorded WITHOUT marking the order shipped.
  const data = {
    trackingNumber: trackingReference,
    courierName,
    shippingStatus: confirmed ? 'SHIPPED' : bookingState,
    shippingSnapshot: mergeDispatch(order, dispatch),
    estimatedDelivery: result.estimatedDeliveryTo ? new Date(result.estimatedDeliveryTo) : order.estimatedDelivery,
  }
  if (confirmed) {
    data.shippedAt = new Date()
    data.status = 'shipped'
  }
  await prisma.order.update({ where: { id: orderId }, data })

  await prisma.logisticsEvent.create({
    data: {
      orderId,
      status: confirmed ? 'SHIPPED' : failed ? 'FAILED' : 'PENDING',
      message: confirmed
        ? `${courierName} shipment booked. Tracking: ${trackingReference}`
        : failed
          ? `${courierName} booking failed (${result.submissionStatus || 'unknown'}).`
          : `${courierName} booking submitted — awaiting carrier confirmation. Ref: ${trackingReference}`,
      location: 'TOCA Fulfillment Center',
    },
  })

  await prisma.auditLog.create({
    data: {
      adminUserId: adminId || null,
      action: 'CREATE_SHIPMENT',
      entity: 'Order',
      entityId: orderId,
      details: { provider, serviceLevelCode, providerSlug: dispatch.providerSlug, trackingReference, bookingState },
    },
  })

  // Notify only when the shipment is genuinely confirmed, and only once.
  if (confirmed && priorStatus !== 'shipped') {
    await notifyDispatched(orderId)
  }

  return {
    provider,
    providerName: meta.name,
    bookingState,
    confirmed,
    trackingNumber: trackingReference,
    shipmentId: result.shipmentId || null,
    status: result.status || null,
    submissionStatus: result.submissionStatus || null,
    estimatedDeliveryFrom: result.estimatedDeliveryFrom || null,
    estimatedDeliveryTo: result.estimatedDeliveryTo || null,
    rate: result.rate ?? null,
    message: confirmed
      ? 'Shipment confirmed.'
      : failed
        ? 'The provider could not confirm the booking. No shipment was created — you can retry.'
        : 'Booking submitted. Bob Go is confirming with the carrier — check status shortly before the customer is notified.',
  }
}

/** Fire the dispatch email + WhatsApp, isolated so a failure never breaks booking. */
async function notifyDispatched(orderId) {
  try {
    await sendWhatsAppNotification(orderId, 'SHIPPED')
    await sendOrderDispatched(orderId)
  } catch (err) {
    console.error('[dispatch] notification failed for', orderId, '-', err.message)
  }
}

// ── Async confirmation (Bob Go) ─────────────────────────────────────────────────

/**
 * Re-query the provider's authoritative status for a pending async booking and,
 * if the carrier has now accepted it, advance the order to SHIPPED and send the
 * (idempotent) dispatch notification. Safe to call repeatedly.
 */
export async function refreshShipmentStatus(orderId, adminId) {
  const order = await loadOrder(orderId)
  if (!order) throw Object.assign(new Error('Order not found'), { status: 404 })
  const provider = providerForOrder(order)
  const snap = dispatchSnapshot(order)
  const ref = snap?.trackingReference || order.trackingNumber
  if (!ref) throw Object.assign(new Error('Order has no shipment reference'), { status: 400 })

  // Only Bob Go has a pending-confirmation phase. TCG is already authoritative.
  if (provider !== 'BOBGO') {
    return { provider, bookingState: snap?.bookingState || 'CONFIRMED', changed: false, shippingStatus: order.shippingStatus }
  }

  const raw = await bobgo.getShipment(ref)
  const submissionStatus = raw?.submission_status || raw?.status || null
  const providerStatus = raw?.status || null
  const confirmed = submissionStatus === 'success' || ['collected', 'in-transit', 'delivered', 'out-for-delivery', 'ready-for-pickup', 'awaiting-dropoff', 'pending-collection'].includes((providerStatus || '').toLowerCase())
  const failed = ['failed', 'failed-collection', 'cancelled', 'cancelled-by-courier', 'returned-to-sender'].includes((submissionStatus || providerStatus || '').toLowerCase())

  const wasPending = (snap?.bookingState || order.shippingStatus) === 'BOOKING_PENDING'
  const newState = confirmed ? 'CONFIRMED' : failed ? 'FAILED' : 'BOOKING_PENDING'

  const dispatch = { ...(snap || {}), bookingState: newState, submissionStatus, providerStatus, checkedAt: new Date().toISOString() }
  const data = { shippingSnapshot: mergeDispatch(order, dispatch) }
  if (confirmed) {
    data.shippingStatus = 'SHIPPED'
    if (!order.shippedAt) data.shippedAt = new Date()
    if (order.status !== 'shipped') data.status = 'shipped'
  } else if (failed) {
    data.shippingStatus = 'FAILED'
  }
  await prisma.order.update({ where: { id: orderId }, data })

  if (confirmed && wasPending) {
    await prisma.logisticsEvent.create({
      data: { orderId, status: 'SHIPPED', message: `Bob Go confirmed the shipment (${providerStatus || 'accepted'}).`, location: 'Carrier' },
    })
    if (order.status !== 'shipped' && order.dispatchEmailStatus !== 'SENT') {
      await notifyDispatched(orderId)
    }
  }

  return { provider, bookingState: newState, changed: newState !== (snap?.bookingState || null), confirmed, failed, shippingStatus: data.shippingStatus || order.shippingStatus, submissionStatus, providerStatus }
}

// ── Label / Cancel ───────────────────────────────────────────────────────────

export async function getShipmentLabel(orderId) {
  const order = await loadOrder(orderId)
  if (!order) throw Object.assign(new Error('Order not found'), { status: 404 })
  const provider = providerForOrder(order)
  const snap = dispatchSnapshot(order)
  if (provider === 'TCG') {
    const id = snap?.providerShipmentId || order.trackingNumber
    if (!id) throw Object.assign(new Error('No shipment reference for label'), { status: 400 })
    return tcg.getLabel(id)
  }
  if (provider === 'ARAMEX') {
    // Aramex returns the label URL at booking time (long-lived 4x6 template);
    // there is no get-label-by-waybill call, so serve the stored URL.
    if (snap?.labelUrl) return { url: snap.labelUrl }
    throw Object.assign(new Error('No Aramex label on file for this order'), { status: 400 })
  }
  const ref = snap?.trackingReference || order.trackingNumber
  if (!ref) throw Object.assign(new Error('No shipment reference for label'), { status: 400 })
  return bobgo.getLabel(ref)
}

export async function cancelShipment(orderId, adminId) {
  const order = await loadOrder(orderId)
  if (!order) throw Object.assign(new Error('Order not found'), { status: 404 })
  const provider = providerForOrder(order)
  const snap = dispatchSnapshot(order)
  const ref = snap?.trackingReference || order.trackingNumber
  if (!ref) throw Object.assign(new Error('Order has no shipment to cancel'), { status: 400 })
  if (order.shippingStatus === 'CANCELLED') {
    return { ok: true, alreadyCancelled: true }
  }

  const adapter = PROVIDERS[provider].adapter
  await adapter.cancelShipment(ref)

  await prisma.order.update({
    where: { id: orderId },
    data: { shippingStatus: 'CANCELLED', shippingSnapshot: mergeDispatch(order, { ...(snap || {}), bookingState: 'CANCELLED', cancelledAt: new Date().toISOString() }) },
  })
  await prisma.logisticsEvent.create({
    data: { orderId, status: 'CANCELLED', message: `${PROVIDERS[provider].name} shipment cancelled.` },
  })
  await prisma.auditLog.create({
    data: { adminUserId: adminId || null, action: 'CANCEL_SHIPMENT', entity: 'Order', entityId: orderId, details: { provider, trackingReference: ref } },
  })
  return { ok: true, provider }
}

// ── Tracking sync (provider-neutral) ─────────────────────────────────────────

function cleanEventText(s, max = 300) {
  return String(s || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

/**
 * Pull the authoritative tracking timeline for an order from its own provider
 * and apply it: append any new checkpoint events (deduped on message), update
 * the summary shipping status, and — if the order was still awaiting carrier
 * confirmation — advance it and send the dispatch notification exactly once.
 * Works for any provider whose adapter implements trackShipment (TCG, Bob Go,
 * Aramex). Used by the Bob Go webhook (body is only a trigger; this is the
 * truth) and the manual sync route. Idempotent: repeated calls add nothing and
 * never re-notify.
 */
export async function syncShipmentTracking(orderId) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { logisticsEvents: { select: { message: true } } },
  })
  if (!order) throw Object.assign(new Error('Order not found'), { status: 404 })
  const provider = providerForOrder(order)
  const meta = PROVIDERS[provider]
  if (!meta?.adapter?.trackShipment) return { skipped: 'provider has no tracking' }
  const snap = dispatchSnapshot(order)
  const ref = snap?.trackingReference || order.trackingNumber
  if (!ref) return { skipped: 'no tracking reference' }

  const tracking = await meta.adapter.trackShipment(ref)
  // Adapters return {} / [] / null when the shipment isn't found yet.
  if (!tracking || Array.isArray(tracking) || !Array.isArray(tracking.events)) {
    return { skipped: 'not found at courier' }
  }

  // Append new checkpoints oldest-first so the timeline reads in order.
  const label = meta.name
  const seen = new Set(order.logisticsEvents.map((e) => e.message))
  const ordered = (tracking.events || []).slice().sort((a, b) => new Date(a.timestamp || 0) - new Date(b.timestamp || 0))
  let synced = 0
  for (const ev of ordered) {
    const msg = `[${label}] ${cleanEventText(ev.message || ev.status)}`
    if (seen.has(msg)) continue
    seen.add(msg)
    await addTrackingEvent(order.id, {
      status: ev.status || 'IN_TRANSIT',
      message: msg,
      location: ev.location ? cleanEventText(ev.location, 120) : null,
      advanceOrderStatus: false,
    })
    synced++
  }

  const latest = tracking.status || order.shippingStatus || 'IN_TRANSIT'
  const estTo = tracking.estimatedDeliveryTo || tracking.estimatedDeliveryFrom
  // A live tracking status means the carrier has accepted the shipment.
  const wasPending = snap?.bookingState === 'BOOKING_PENDING' || order.shippingStatus === 'BOOKING_PENDING'
  const nowLive = !!latest && latest !== 'BOOKING_PENDING' && latest !== 'FAILED' && latest !== 'CANCELLED'
  const confirmedNow = wasPending && nowLive

  const data = { shippingStatus: latest }
  if (estTo) data.estimatedDelivery = new Date(estTo)
  if (latest === 'DELIVERED') data.status = 'delivered'
  else if (confirmedNow && order.status !== 'shipped') data.status = 'shipped'
  if (confirmedNow) {
    if (!order.shippedAt) data.shippedAt = new Date()
    data.shippingSnapshot = mergeDispatch(order, { ...(snap || {}), bookingState: 'CONFIRMED', providerStatus: tracking.bobgoStatus || latest })
  }
  await prisma.order.update({ where: { id: order.id }, data })

  // Notify exactly once, when the shipment first becomes live.
  if (confirmedNow && order.status !== 'shipped' && order.dispatchEmailStatus !== 'SENT') {
    await notifyDispatched(order.id)
  }

  return { synced, status: latest, confirmedNow }
}

// Backward-compatible name used by the Bob Go webhook and the manual sync route.
export const syncBobgoShipment = syncShipmentTracking

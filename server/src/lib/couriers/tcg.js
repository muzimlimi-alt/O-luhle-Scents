/**
 * The Courier Guy (TCG) courier adapter.
 *
 * API base: https://api.shiplogic.com (The Courier Guy runs on Shiplogic)
 * Auth:     Bearer token (TCG_API_KEY env var or GlobalSetting 'tcg_api_key')
 *
 * Implements the courier provider interface:
 *   getRates(params)          → [{ service, price, minDays, maxDays, serviceLevelCode }]
 *   createShipment(params)    → { trackingNumber, shipmentId, label, courierRef }
 *   trackShipment(ref)        → [{ status, message, location, timestamp }]
 *   cancelShipment(ref)       → { ok }
 *   getLabel(shipmentId)      → { url }
 */

import prisma from '../prisma.js'

// The Courier Guy's API is powered by Shiplogic; api.shiplogic.com is the live
// host (the old api.portal.thecourierguy.co.za host returns 401 for every key).
const TCG_BASE = process.env.TCG_API_BASE || 'https://api.shiplogic.com'

async function getApiKey() {
  // Admin-managed key (Shipping → Integrations) wins over the .env default, so
  // what an admin enters in the dashboard is actually the key used. Env remains
  // a fallback for local/dev bootstrapping before any key is saved.
  const row = await prisma.globalSetting.findUnique({ where: { key: 'tcg_api_key' } })
  if (row?.value?.trim()) return row.value.trim()
  if (process.env.TCG_API_KEY) return process.env.TCG_API_KEY
  throw new Error('TCG_API_KEY not configured — set it in admin Shipping → Integrations')
}

async function tcgFetch(path, options = {}) {
  const apiKey = await getApiKey()
  const url = `${TCG_BASE}${path}`
  const res = await fetch(url, {
    ...options,
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      ...options.headers,
    },
  })

  if (!res.ok) {
    // Read the body once as text, then try JSON — Shiplogic sometimes returns a
    // plain-text reason ("could not create shipment: …") and sometimes a JSON
    // object. Fall through fields so the message is never blank.
    const raw = await res.text().catch(() => '')
    let body = raw
    try { body = JSON.parse(raw) } catch { /* keep the raw text */ }
    const msg = (body && typeof body === 'object')
      ? (body.message || body.error || body.detail || raw || JSON.stringify(body))
      : (raw || `HTTP ${res.status}`)
    throw Object.assign(new Error(`TCG API ${res.status}: ${msg}`), { status: res.status, tcgResponse: body })
  }

  if (res.status === 204) return null
  return res.json()
}

function buildAddress(addr) {
  return {
    type: addr.type || 'business',
    company: addr.company || '',
    street_address: addr.street || addr.streetAddress || addr.street_address || '',
    local_area: addr.localArea || addr.local_area || '',
    city: addr.city || '',
    zone: addr.province || addr.zone || '',
    country: addr.country || 'ZA',
    code: addr.postalCode || addr.postal_code || addr.code || '',
    ...(addr.lat ? { lat: parseFloat(addr.lat) } : {}),
    ...(addr.lng ? { lng: parseFloat(addr.lng) } : {}),
  }
}

function buildParcels(parcels) {
  return parcels.map(p => ({
    parcel_description: p.description || 'Fragrance products',
    submitted_length_cm: p.lengthCm || Math.ceil((p.lengthMm || 200) / 10),
    submitted_width_cm: p.widthCm || Math.ceil((p.widthMm || 150) / 10),
    submitted_height_cm: p.heightCm || Math.ceil((p.heightMm || 100) / 10),
    submitted_weight_kg: p.weightKg || Math.ceil((p.weightGrams || 500) / 1000),
  }))
}

// ── Public interface ─────────────────────────────────────────────────────────

export default {
  /**
   * Get shipping rates from TCG.
   * @returns {Array<{ service, serviceLevelCode, price, minDays, maxDays, rateId }>}
   */
  async getRates({ collectionAddress, deliveryAddress, parcels, declaredValue }) {
    const body = {
      collection_address: buildAddress(collectionAddress),
      delivery_address: buildAddress(deliveryAddress),
      parcels: buildParcels(parcels),
      ...(declaredValue ? { declared_value: declaredValue } : {}),
    }

    const data = await tcgFetch('/rates', {
      method: 'POST',
      body: JSON.stringify(body),
    })

    if (!data?.rates) return []

    return data.rates.map(r => ({
      service: r.service_level?.name || r.service_level_name || 'Standard',
      serviceLevelCode: r.service_level?.code || r.service_level_code || 'ECO',
      price: parseFloat(r.charge_amount ?? r.rate ?? 0),
      minDays: r.delivery_date_from ? daysFromNow(r.delivery_date_from) : null,
      maxDays: r.delivery_date_to ? daysFromNow(r.delivery_date_to) : null,
      rateId: r.service_level?.id || r.service_level_id || null,
    }))
  },

  /**
   * Create a shipment (waybill) with TCG.
   * @returns {{ trackingNumber, shipmentId, estimatedCollection, estimatedDelivery }}
   */
  async createShipment({
    collectionAddress, collectionContact,
    deliveryAddress, deliveryContact,
    parcels, serviceLevelCode = 'ECO',
    customerReference, specialInstructions, declaredValue,
    collectionMinDate, deliveryMinDate,
  }) {
    const body = {
      collection_address: buildAddress(collectionAddress),
      collection_contact: {
        name: collectionContact?.name || 'TOCA Fulfillment',
        mobile_number: collectionContact?.phone || collectionContact?.mobile_number || '',
        email: collectionContact?.email || '',
      },
      delivery_address: buildAddress(deliveryAddress),
      delivery_contact: {
        name: deliveryContact?.name || '',
        mobile_number: deliveryContact?.phone || deliveryContact?.mobile_number || '',
        email: deliveryContact?.email || '',
      },
      parcels: buildParcels(parcels),
      service_level_code: serviceLevelCode,
      ...(customerReference ? { customer_reference: customerReference } : {}),
      ...(specialInstructions ? { special_instructions_delivery: specialInstructions } : {}),
      ...(declaredValue ? { declared_value: declaredValue } : {}),
      ...(collectionMinDate ? { collection_min_date: collectionMinDate } : {}),
      ...(deliveryMinDate ? { delivery_min_date: deliveryMinDate } : {}),
      mute_notifications: false,
    }

    const data = await tcgFetch('/shipments', {
      method: 'POST',
      body: JSON.stringify(body),
    })

    return {
      trackingNumber: data.custom_tracking_reference || data.short_tracking_reference,
      shipmentId: data.id,
      status: data.status,
      estimatedCollection: data.estimated_collection || null,
      estimatedDeliveryFrom: data.estimated_delivery_from || null,
      estimatedDeliveryTo: data.estimated_delivery_to || null,
      rate: data.rate,
    }
  },

  /**
   * Track a shipment by its tracking reference.
   * @returns {Array<{ status, message, location, timestamp }>}
   */
  async trackShipment(trackingReference) {
    const data = await tcgFetch(
      `/tracking/shipments?tracking_reference=${encodeURIComponent(trackingReference)}`
    )

    if (!data?.shipments?.length) return []

    const shipment = data.shipments[0]
    const events = (shipment.tracking_events || []).map(e => ({
      status: mapTcgStatus(e.status),
      tcgStatus: e.status,
      message: e.message || statusLabel(e.status),
      location: e.location || null,
      timestamp: e.date,
      source: e.source || null,
    }))

    return {
      status: mapTcgStatus(shipment.status),
      tcgStatus: shipment.status,
      estimatedDeliveryFrom: shipment.estimated_delivery_from,
      estimatedDeliveryTo: shipment.estimated_delivery_to,
      events,
    }
  },

  /**
   * Cancel a shipment.
   */
  async cancelShipment(trackingReference) {
    await tcgFetch('/shipments/cancel', {
      method: 'POST',
      body: JSON.stringify({ tracking_reference: trackingReference }),
    })
    return { ok: true }
  },

  /**
   * Get the waybill/label PDF URL for a shipment.
   */
  async getLabel(shipmentId) {
    const data = await tcgFetch(`/shipments/label?id=${encodeURIComponent(shipmentId)}`)
    return { url: data?.url || data }
  },

  /**
   * Get a shipment by tracking reference.
   */
  async getShipment(trackingReference) {
    const data = await tcgFetch(
      `/shipments?tracking_reference=${encodeURIComponent(trackingReference)}`
    )
    if (!data?.shipments?.length) return null
    return data.shipments[0]
  },
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function daysFromNow(dateStr) {
  if (!dateStr) return null
  const diff = new Date(dateStr) - new Date()
  return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)))
}

const TCG_STATUS_MAP = {
  'quote': 'PENDING',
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

function mapTcgStatus(tcgStatus) {
  return TCG_STATUS_MAP[tcgStatus] || 'IN_TRANSIT'
}

function statusLabel(tcgStatus) {
  const labels = {
    'submitted': 'Shipment booked',
    'collection-assigned': 'Driver assigned for collection',
    'collection-accepted': 'Driver en route to collect',
    'collected': 'Package collected',
    'at-hub': 'At sorting hub',
    'in-transit': 'In transit between hubs',
    'at-destination-hub': 'At destination hub',
    'out-for-delivery': 'Out for delivery',
    'delivery-assigned': 'Driver assigned for delivery',
    'delivered': 'Delivered',
    'cancelled': 'Shipment cancelled',
    'returned-to-sender': 'Returned to sender',
    'delivery-failed-attempt': 'Delivery attempted — unsuccessful',
    'delivery-exception': 'Delivery issue — requires attention',
  }
  return labels[tcgStatus] || tcgStatus?.replace(/-/g, ' ') || ''
}

/**
 * Bob Go courier aggregator adapter.
 *
 * Bob Go is a multi-courier aggregator: one integration exposes rates, booking,
 * tracking, waybills and webhooks across several South African courier partners.
 * (Bob Go separated from Shiplogic / The Courier Guy in July 2025 and is now an
 * independent business with its own API — this is NOT the Shiplogic host.)
 *
 * API base: https://api.bobgo.co.za        (production)
 *           https://api.sandbox.bobgo.co.za (sandbox — full test env, no billing)
 * Auth:     Bearer token (GlobalSetting 'bobgo_api_key' or BOBGO_API_KEY env)
 * Env:      GlobalSetting 'bobgo_environment' ('sandbox' default | 'production')
 *
 * Implements the same provider interface as the TCG adapter so a provider-neutral
 * engine can call either interchangeably:
 *   getRates(params)          → [{ service, serviceLevelCode, price, minDays, maxDays, rateId, providerSlug, providerName }]
 *   createShipment(params)    → { trackingNumber, shipmentId, status, submissionStatus, providerTrackingReference, ... }
 *   trackShipment(ref)        → { status, bobgoStatus, estimatedDeliveryFrom, estimatedDeliveryTo, events: [...] }
 *   cancelShipment(ref)       → { ok }
 *   getLabel(ref)             → { url, queued }
 *   getShipment(ref)          → raw shipment object or null
 *   testConnection()          → { ok, environment, message }
 *
 * IMPORTANT — asynchronous submission:
 *   Creating a shipment does NOT mean the courier has accepted it. Bob Go returns
 *   a `submission_status` that progresses (pending-rates → … → success | failed).
 *   Treat a booking as confirmed only once submission_status === 'success' (and
 *   the shipment status is not a failure). Callers should poll getShipment (or
 *   wait for a tracking/updated webhook) before promising the customer a dispatch.
 */

import prisma from '../prisma.js'

const BASES = {
  sandbox: 'https://api.sandbox.bobgo.co.za',
  production: 'https://api.bobgo.co.za',
}

async function getEnvironment() {
  const row = await prisma.globalSetting.findUnique({ where: { key: 'bobgo_environment' } })
  const val = (row?.value || process.env.BOBGO_ENVIRONMENT || 'sandbox').trim().toLowerCase()
  return val === 'production' || val === 'prod' || val === 'live' ? 'production' : 'sandbox'
}

async function getBaseUrl() {
  if (process.env.BOBGO_API_BASE) return process.env.BOBGO_API_BASE.replace(/\/+$/, '')
  return BASES[await getEnvironment()]
}

async function getApiKey() {
  // Admin-managed key (Shipping → Integrations) wins over the .env default, so
  // what an admin enters in the dashboard is actually the key used. Env remains
  // a fallback for local/dev bootstrapping before any key is saved.
  const row = await prisma.globalSetting.findUnique({ where: { key: 'bobgo_api_key' } })
  if (row?.value?.trim()) return row.value.trim()
  if (process.env.BOBGO_API_KEY) return process.env.BOBGO_API_KEY
  throw new Error('BOBGO_API_KEY not configured — set it in admin Shipping → Integrations')
}

async function bobgoFetch(path, options = {}) {
  const apiKey = await getApiKey()
  const base = await getBaseUrl()
  const url = `${base}${path}`
  const res = await fetch(url, {
    ...options,
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      ...options.headers,
    },
  })

  if (!res.ok) {
    // Bob Go errors are `{ "message": "..." }`; fall through to raw text so the
    // surfaced message is never blank.
    const raw = await res.text().catch(() => '')
    let body = raw
    try { body = JSON.parse(raw) } catch { /* keep the raw text */ }
    const msg = (body && typeof body === 'object')
      ? (body.message || body.error || body.detail || raw || JSON.stringify(body))
      : (raw || `HTTP ${res.status}`)
    throw Object.assign(new Error(`Bob Go API ${res.status}: ${msg}`), { status: res.status, bobgoResponse: body })
  }

  if (res.status === 204) return null
  const text = await res.text().catch(() => '')
  if (!text) return null
  try { return JSON.parse(text) } catch { return text }
}

function buildAddress(addr = {}) {
  return {
    type: addr.type || 'business',
    company: addr.company || '',
    street_address: addr.street || addr.streetAddress || addr.street_address || '',
    local_area: addr.localArea || addr.local_area || addr.suburb || '',
    city: addr.city || '',
    zone: addr.province || addr.zone || '',
    country: addr.country || 'ZA',
    code: addr.postalCode || addr.postal_code || addr.code || '',
    ...(addr.lat ? { lat: parseFloat(addr.lat) } : {}),
    ...(addr.lng ? { lng: parseFloat(addr.lng) } : {}),
  }
}

function buildParcels(parcels = []) {
  return parcels.map(p => ({
    description: p.description || 'Fragrance products',
    submitted_length_cm: p.lengthCm || Math.ceil((p.lengthMm || 200) / 10),
    submitted_width_cm: p.widthCm || Math.ceil((p.widthMm || 150) / 10),
    submitted_height_cm: p.heightCm || Math.ceil((p.heightMm || 100) / 10),
    submitted_weight_kg: p.weightKg || Math.max(1, Math.ceil((p.weightGrams || 500) / 1000)),
  }))
}

// ── Public interface ─────────────────────────────────────────────────────────

export default {
  /**
   * Get aggregated shipping rates across Bob Go's enabled courier partners.
   * Flattens every provider's successful service levels into a single list so a
   * caller can compare them alongside TCG's direct rates.
   * @returns {Array<{ service, serviceLevelCode, price, priceExclVat, minDays, maxDays, rateId, providerSlug, providerName, chargedWeightKg }>}
   */
  async getRates({ collectionAddress, deliveryAddress, parcels, declaredValue, providers, serviceLevels, timeout }) {
    const body = {
      collection_address: buildAddress(collectionAddress),
      delivery_address: buildAddress(deliveryAddress),
      parcels: buildParcels(parcels),
      ...(declaredValue ? { declared_value: declaredValue } : {}),
      ...(providers ? { providers } : {}),
      ...(serviceLevels ? { service_levels: serviceLevels } : {}),
      ...(timeout ? { timeout } : {}),
    }

    const data = await bobgoFetch('/v2/rates', {
      method: 'POST',
      body: JSON.stringify(body),
    })

    return normalizeRates(data)
  },

  /**
   * Create a shipment (book a waybill) through Bob Go.
   *
   * ASYNC: inspect `submissionStatus` — only 'success' means the courier has
   * accepted the booking. `providerTrackingReference` (the courier waybill) is
   * typically null until acceptance; `trackingNumber` is Bob Go's own reference,
   * which is what you track and cancel against.
   *
   * @returns {{ trackingNumber, shipmentId, status, submissionStatus, providerTrackingReference, providerSlug, estimatedDeliveryFrom, estimatedDeliveryTo, rate }}
   */
  async createShipment({
    collectionAddress, collectionContact,
    deliveryAddress, deliveryContact,
    parcels, serviceLevelCode, providerSlug,
    selectedRateRequestId, customerReference, customTrackingReference,
    specialInstructions, declaredValue, timeout,
  }) {
    const body = {
      provider_slug: providerSlug,
      service_level_code: serviceLevelCode,
      collection_address: buildAddress(collectionAddress),
      delivery_address: buildAddress(deliveryAddress),
      parcels: buildParcels(parcels),
      collection_contact_name: collectionContact?.name || 'TOCA Fulfillment',
      collection_contact_mobile_number: collectionContact?.phone || collectionContact?.mobile_number || '',
      collection_contact_email: collectionContact?.email || '',
      delivery_contact_name: deliveryContact?.name || '',
      delivery_contact_mobile_number: deliveryContact?.phone || deliveryContact?.mobile_number || '',
      delivery_contact_email: deliveryContact?.email || '',
      ...(selectedRateRequestId ? { selected_rate_request_id: selectedRateRequestId } : {}),
      ...(customerReference ? { custom_order_number: customerReference } : {}),
      ...(customTrackingReference ? { custom_tracking_reference: customTrackingReference } : {}),
      ...(specialInstructions ? { instructions_collection: specialInstructions, instructions_delivery: specialInstructions } : {}),
      ...(declaredValue ? { declared_value: declaredValue } : {}),
      ...(timeout ? { timeout } : {}),
    }

    const data = await bobgoFetch('/v2/shipments', {
      method: 'POST',
      body: JSON.stringify(body),
    })

    return normalizeShipment(data)
  },

  /**
   * Track a shipment by its Bob Go tracking reference.
   * @returns {{ status, bobgoStatus, statusFriendly, estimatedDeliveryFrom, estimatedDeliveryTo, events: [...] }}
   */
  async trackShipment(trackingReference) {
    const data = await bobgoFetch(
      `/v2/tracking?tracking_reference=${encodeURIComponent(trackingReference)}`
    )

    // Bob Go returns an array; take the first shipment.
    const shipment = Array.isArray(data) ? data[0] : (data?.shipments?.[0] || data)
    if (!shipment) return { status: null, bobgoStatus: null, events: [] }

    const checkpoints = shipment.checkpoints || shipment.tracking_events || []
    const events = checkpoints.map(e => ({
      status: mapBobgoStatus(e.status),
      bobgoStatus: e.status,
      message: e.message || e.status_friendly || statusLabel(e.status),
      location: e.location || null,
      timestamp: e.time || e.date || e.timestamp || null,
      source: e.source || 'bobgo',
    }))

    return {
      status: mapBobgoStatus(shipment.status),
      bobgoStatus: shipment.status,
      statusFriendly: shipment.status_friendly || statusLabel(shipment.status),
      estimatedDeliveryFrom: shipment.shipment_estimated_delivery_date_from || shipment.estimated_delivery_from || null,
      estimatedDeliveryTo: shipment.shipment_estimated_delivery_date_to || shipment.estimated_delivery_to || null,
      events,
    }
  },

  /**
   * Cancel a shipment by its Bob Go tracking reference.
   * Only valid while the shipment is in a cancellable status.
   */
  async cancelShipment(trackingReference, note) {
    await bobgoFetch('/v2/shipments/cancel', {
      method: 'POST',
      body: JSON.stringify({ tracking_reference: trackingReference, ...(note ? { note } : {}) }),
    })
    return { ok: true }
  },

  /**
   * Get the waybill/label PDF for a shipment. The PDF may be generated
   * asynchronously, in which case `queued` is true and `url` is null — retry
   * shortly for the download link (valid ~24h).
   * @returns {{ url, queued }}
   */
  async getLabel(trackingReference) {
    const refs = JSON.stringify([trackingReference])
    const data = await bobgoFetch(
      `/v2/shipments/waybill?tracking_references=${encodeURIComponent(refs)}`
    )
    return {
      url: data?.download_url || null,
      queued: !!data?.pdf_queued && !data?.download_url,
      ready: !!data?.waybills_ready,
    }
  },

  /**
   * Get the raw shipment record by tracking reference (carries submission_status
   * for async lifecycle tracking). Returns null if not found.
   */
  async getShipment(trackingReference) {
    const data = await bobgoFetch(
      `/v2/shipments?tracking_reference=${encodeURIComponent(trackingReference)}`
    )
    const shipment = Array.isArray(data)
      ? data[0]
      : (data?.shipments?.[0] || (data?.id ? data : null))
    return shipment || null
  },

  /**
   * Lightweight connectivity/auth check for the Integrations UI. Hits a tracking
   * lookup with a throwaway reference: a 401/403 means the key is bad, anything
   * else (200 or 404-not-found) means the key authenticates.
   * @returns {{ ok, environment, message }}
   */
  async testConnection() {
    const environment = await getEnvironment()
    try {
      await bobgoFetch('/v2/tracking?tracking_reference=__toca_conn_check__')
      return { ok: true, environment, message: `Connected to Bob Go (${environment}).` }
    } catch (err) {
      // 404 (unknown reference) still proves the key authenticates.
      if (err.status === 404) {
        return { ok: true, environment, message: `Connected to Bob Go (${environment}).` }
      }
      if (err.status === 401 || err.status === 403) {
        return { ok: false, environment, message: `Bob Go rejected the API key (${err.status}). Check the key and environment.` }
      }
      return { ok: false, environment, message: err.message || 'Could not reach Bob Go.' }
    }
  },
}

// ── Normalizers (pure — unit-tested) ───────────────────────────────────────────

/**
 * Flatten a Bob Go /v2/rates response into a comparable rate list, keeping only
 * service levels that came back with status 'success'. Exported for testing.
 */
export function normalizeRates(data) {
  if (!data) return []
  const selectedRateRequestId = data.id || data.selected_rate_request_id || null
  const providerRequests = data.provider_rate_requests || data.rates || []
  const out = []

  for (const pr of providerRequests) {
    const providerSlug = pr.provider_slug || pr.slug || null
    const providerName = pr.provider_name || pr.name || providerSlug || 'Courier'
    const responses = pr.responses || pr.rates || []
    for (const r of responses) {
      const status = (r.status || 'success').toLowerCase()
      if (status !== 'success') continue
      out.push({
        service: r.service_level_name || r.service_level?.name || r.name || 'Standard',
        serviceLevelCode: r.service_level_code || r.service_level?.code || r.code || 'ECO',
        price: parseFloat(r.rate_amount ?? r.rate ?? r.charge_amount ?? 0),
        priceExclVat: r.rate_amount_excl_vat != null ? parseFloat(r.rate_amount_excl_vat) : null,
        minDays: numOrNull(r.min_delivery_days ?? r.service_level?.delivery_days_from ?? r.delivery_days_from),
        maxDays: numOrNull(r.max_delivery_days ?? r.service_level?.delivery_days_to ?? r.delivery_days_to),
        chargedWeightKg: numOrNull(r.charged_weight_kg),
        rateId: r.rate_id || r.id || null,
        selectedRateRequestId,
        providerSlug,
        providerName,
      })
    }
  }

  // Cheapest first — the natural default for comparison.
  out.sort((a, b) => a.price - b.price)
  return out
}

/**
 * Normalize a Bob Go /v2/shipments create response. Exported for testing.
 */
export function normalizeShipment(data) {
  if (!data) return { trackingNumber: null, shipmentId: null, status: null, submissionStatus: null, confirmed: false }
  const submissionStatus = data.submission_status || null
  const rawStatus = data.status || null
  return {
    trackingNumber: data.tracking_reference || data.custom_tracking_reference || null,
    shipmentId: data.id || null,
    status: mapBobgoStatus(rawStatus),
    bobgoStatus: rawStatus,
    submissionStatus,
    providerTrackingReference: data.provider_tracking_reference || null,
    providerSlug: data.provider_slug || null,
    estimatedDeliveryFrom: data.shipment_estimated_delivery_date_from || data.estimated_delivery_from || null,
    estimatedDeliveryTo: data.shipment_estimated_delivery_date_to || data.estimated_delivery_to || null,
    rate: data.rate_amount != null ? parseFloat(data.rate_amount) : (data.rate ?? null),
    // Convenience flag: a booking is only truly confirmed once submission succeeds
    // and the shipment is not in a failure/cancel state.
    confirmed: submissionStatus === 'success' && !isFailureStatus(rawStatus),
  }
}

// ── Status mapping (pure — unit-tested) ─────────────────────────────────────────

const BOBGO_STATUS_MAP = {
  // pre-collection
  'pending-collection': 'PENDING',
  'awaiting-dropoff': 'PENDING',
  'pending-rates': 'PENDING',
  'submitted': 'PENDING',
  'pending': 'PENDING',
  // collected
  'collected': 'PICKED_UP',
  // transit
  'in-transit': 'IN_TRANSIT',
  // delivery
  'out-for-delivery': 'OUT_FOR_DELIVERY',
  'ready-for-pickup': 'OUT_FOR_DELIVERY',
  // delivered
  'delivered': 'DELIVERED',
  'finalised': 'DELIVERED',
  'finalized': 'DELIVERED',
  // returns
  'returned-to-sender': 'RETURNED',
  // exceptions
  'collection-exception': 'DELIVERY_FAILED',
  'delivery-exception': 'DELIVERY_FAILED',
  'failed-collection': 'DELIVERY_FAILED',
  'failed-delivery': 'DELIVERY_FAILED',
  // cancellations
  'cancelled': 'CANCELLED',
  'canceled': 'CANCELLED',
  'cancelled-by-courier': 'CANCELLED',
}

/** Map a Bob Go status to TOCA's internal shipping vocabulary. Exported for testing. */
export function mapBobgoStatus(bobgoStatus) {
  if (!bobgoStatus) return null
  return BOBGO_STATUS_MAP[String(bobgoStatus).toLowerCase()] || 'IN_TRANSIT'
}

function isFailureStatus(bobgoStatus) {
  const mapped = mapBobgoStatus(bobgoStatus)
  return mapped === 'CANCELLED' || mapped === 'RETURNED' || mapped === 'DELIVERY_FAILED'
}

function statusLabel(bobgoStatus) {
  const labels = {
    'pending-collection': 'Awaiting courier collection',
    'awaiting-dropoff': 'Awaiting drop-off',
    'pending-rates': 'Preparing shipment',
    'submitted': 'Shipment booked',
    'collected': 'Package collected',
    'in-transit': 'In transit',
    'out-for-delivery': 'Out for delivery',
    'ready-for-pickup': 'Ready for pickup',
    'delivered': 'Delivered',
    'finalised': 'Delivered',
    'returned-to-sender': 'Returned to sender',
    'collection-exception': 'Collection issue — requires attention',
    'delivery-exception': 'Delivery issue — requires attention',
    'failed-collection': 'Collection attempt unsuccessful',
    'failed-delivery': 'Delivery attempt unsuccessful',
    'cancelled': 'Shipment cancelled',
    'cancelled-by-courier': 'Cancelled by courier',
  }
  return labels[String(bobgoStatus || '').toLowerCase()] || String(bobgoStatus || '').replace(/-/g, ' ')
}

function numOrNull(v) {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/**
 * Aramex South Africa ("nService") courier adapter.
 *
 * API base: https://nservice.aramex.co.za  (JSON, not the global SOAP service)
 * Auth:     account credentials IN THE REQUEST BODY (no header/token) —
 *           email_address + password + account_number, read from GlobalSettings
 *           aramex_email / aramex_password / aramex_account_number (Shipping →
 *           Integrations), with env fallbacks ARAMEX_EMAIL / ARAMEX_PASSWORD /
 *           ARAMEX_ACCOUNT_NUMBER.
 *
 * Documented endpoints (nService V1 JSON):
 *   POST /Json/JsonV1/GetRate            — one call PER service type
 *   POST /Json/JsonV1/SubmitWaybill      — synchronous; returns waybill + label URL
 *   POST /Json/JsonV1/GetWaybillTracking — tracking events for a waybill
 *   (no cancellation endpoint is documented — cancelShipment throws)
 *
 * Implements the shared courier interface used by dispatchService:
 *   getRates / createShipment / trackShipment / getLabel / cancelShipment /
 *   getShipment / testConnection, plus exported pure helpers for tests.
 *
 * NOTE: built to the published nService field spec. Field casing/nesting of the
 * parcels array and the status_code success values are not fully enumerated in
 * the public docs, so the booking/tracking paths are documented-to-spec but
 * NOT live-verified (no sandbox account). Rate parsing, status mapping and
 * request building are unit-tested.
 */

import prisma from '../prisma.js'

const ARAMEX_BASE = process.env.ARAMEX_API_BASE || 'https://nservice.aramex.co.za'

// Domestic SA service types (per the nService Rate Calculator docs).
export const ARAMEX_SERVICES = {
  SMP: 'Same Day',
  EMD: 'Early Morning',
  ONP: 'Overnight',
  PEC: 'Economy',
  PEX: 'Road Express',
}
// Services quoted by default (one GetRate call each). Overridable via
// ARAMEX_RATE_SERVICES="ONP,PEC,PEX".
const DEFAULT_RATE_SERVICES = (process.env.ARAMEX_RATE_SERVICES || 'ONP,PEC,PEX')
  .split(',').map(s => s.trim().toUpperCase()).filter(Boolean)

async function getSetting(key) {
  const row = await prisma.globalSetting.findUnique({ where: { key } })
  return row?.value?.trim() || ''
}

async function getCredentials() {
  const email = (await getSetting('aramex_email')) || process.env.ARAMEX_EMAIL || ''
  const password = (await getSetting('aramex_password')) || process.env.ARAMEX_PASSWORD || ''
  const account = (await getSetting('aramex_account_number')) || process.env.ARAMEX_ACCOUNT_NUMBER || ''
  if (!email || !password || !account) {
    throw new Error('Aramex credentials not configured — set the account email, password and account number in admin Shipping → Integrations')
  }
  return { email_address: email, password, account_number: account }
}

async function aramexFetch(path, body) {
  const res = await fetch(`${ARAMEX_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
    body: JSON.stringify(body),
  })
  const raw = await res.text().catch(() => '')
  let data = raw
  try { data = JSON.parse(raw) } catch { /* keep raw text */ }
  if (!res.ok) {
    const msg = (data && typeof data === 'object') ? (data.status_description || data.message || raw) : (raw || `HTTP ${res.status}`)
    throw Object.assign(new Error(`Aramex API ${res.status}: ${msg}`), { status: res.status, aramexResponse: data })
  }
  return data
}

// Aramex reports success/failure in a body `status_code` (values not publicly
// enumerated) + `status_description`. Treat a present rate/waybill, or a
// success-ish code, as OK; surface an auth failure as 401 so the dispatcher can
// map it to a clear "check the credentials" message.
export function isAuthFailure(data) {
  const d = (data?.status_description || '').toString().toLowerCase()
  return /auth|password|invalid cred|incorrect|not authori|account.*(invalid|not found)/.test(d)
}
export function isSuccessCode(code) {
  if (code === undefined || code === null || code === '') return false
  const n = Number(code)
  return n === 0 || n === 1 || n === 200
}

function suburbOf(addr = {}) {
  return addr.suburb || addr.localArea || addr.local_area || addr.city || ''
}
function postalOf(addr = {}) {
  return addr.postalCode || addr.postal_code || addr.code || ''
}
function countryOf(addr = {}) {
  return addr.country || 'ZA'
}

function toCmKg(parcels = []) {
  // Aramex wants CM and KG decimals.
  return (parcels.length ? parcels : [{}]).map(p => ({
    weight: round2(p.weightKg ?? (p.weightGrams ? p.weightGrams / 1000 : 0.5)),
    length: round2(p.lengthCm ?? (p.lengthMm ? p.lengthMm / 10 : 20)),
    width: round2(p.widthCm ?? (p.widthMm ? p.widthMm / 10 : 15)),
    height: round2(p.heightCm ?? (p.heightMm ? p.heightMm / 10 : 10)),
    quantity: p.quantity || 1,
    ...(p.value ? { parcel_value: round2(p.value) } : {}),
  }))
}
function round2(n) { return Math.round((Number(n) || 0) * 100) / 100 }

function daysFromNow(dateStr) {
  if (!dateStr) return null
  const t = Date.parse(String(dateStr).replace(/\//g, '-'))
  if (Number.isNaN(t)) return null
  return Math.max(0, Math.ceil((t - Date.now()) / 86400000))
}

// ── Public interface ─────────────────────────────────────────────────────────

export default {
  /**
   * Get Aramex rates. nService requires one GetRate call per service type, so
   * we quote the configured set concurrently and return every successful one,
   * normalised. A single service failing is skipped; an auth failure propagates.
   * @returns {Array<{ service, serviceLevelCode, price, minDays, maxDays, rateId, providerName, chargeableWeightKg }>}
   */
  async getRates({ collectionAddress, deliveryAddress, parcels, declaredValue, services }) {
    const creds = await getCredentials()
    const serviceList = (services && services.length ? services : DEFAULT_RATE_SERVICES)
    const parcelList = toCmKg(parcels)

    const results = await Promise.allSettled(serviceList.map(async (svc) => {
      const body = {
        ...creds,
        sender_country_code: countryOf(collectionAddress),
        sender_suburb: suburbOf(collectionAddress),
        sender_postal_code: postalOf(collectionAddress),
        receiver_country_code: countryOf(deliveryAddress),
        receiver_suburb: suburbOf(deliveryAddress),
        receiver_postal_code: postalOf(deliveryAddress),
        payment_type: 'P',
        service_type: svc,
        is_documents: false,
        require_insurance: !!declaredValue,
        insurance_value: declaredValue ? round2(declaredValue) : 0,
        parcels: parcelList,
      }
      const data = await aramexFetch('/Json/JsonV1/GetRate', body)
      if (isAuthFailure(data)) throw Object.assign(new Error('Aramex rejected the credentials'), { status: 401 })
      return { svc, data }
    }))

    // If every call failed with an auth error, surface that (configured but wrong creds).
    const authFailed = results.every(r => r.status === 'rejected' && r.reason?.status === 401)
    if (authFailed && results.length) {
      throw Object.assign(new Error('Aramex rejected the credentials'), { status: 401 })
    }

    return normalizeRates(results)
  },

  /**
   * Submit a waybill (synchronous). A 4"x6" label (template 1) is requested so
   * the returned label URL is long-lived (docs: valid 3 years, does not expire).
   * @returns {{ trackingNumber, shipmentId, status, rate, labelUrl, confirmed }}
   */
  async createShipment({
    collectionAddress, collectionContact,
    deliveryAddress, deliveryContact,
    parcels, serviceLevelCode = 'ONP',
    customerReference, specialInstructions, declaredValue,
  }) {
    const creds = await getCredentials()
    const parcelList = toCmKg(parcels).map((p, i) => ({
      parcel_number: `${customerReference || 'TOCA'}-${i + 1}`,
      parcel_description: 'Fragrance products',
      ...p,
    }))

    const body = {
      ...creds,
      sender_street_address: collectionAddress.street || collectionAddress.street_address || 'TOCA Fulfillment',
      sender_country_code: countryOf(collectionAddress),
      sender_suburb: suburbOf(collectionAddress),
      sender_postal_code: postalOf(collectionAddress),
      sender_name: collectionContact?.name || 'TOCA',
      sender_contact_person: collectionContact?.name || 'TOCA Fulfillment',
      sender_contact_number: collectionContact?.phone || collectionContact?.mobile_number || '',
      sender_email_address: collectionContact?.email || '',
      receiver_street_address: deliveryAddress.street || deliveryAddress.street_address || '',
      receiver_country_code: countryOf(deliveryAddress),
      receiver_suburb: suburbOf(deliveryAddress),
      receiver_postal_code: postalOf(deliveryAddress),
      receiver_name: deliveryContact?.name || 'Customer',
      receiver_contact_person: deliveryContact?.name || 'Customer',
      receiver_contact_number: deliveryContact?.phone || deliveryContact?.mobile_number || '',
      receiver_email_address: deliveryContact?.email || '',
      payment_type: 'P',
      service_type: serviceLevelCode,
      waybill_print_template: 1,      // 4"x6" label — long-lived URL
      waybill_pdf_fetch_type: 'URL',  // return the label as a URL
      special_instructions: specialInstructions || '',
      require_insurance: !!declaredValue,
      insurance_value: declaredValue ? round2(declaredValue) : 0,
      is_import: false,
      is_document: false,
      ...(customerReference ? { sender_reference1: customerReference } : {}),
      parcels: parcelList,
    }

    const data = await aramexFetch('/Json/JsonV1/SubmitWaybill', body)
    if (isAuthFailure(data)) throw Object.assign(new Error('Aramex rejected the credentials'), { status: 401 })
    const waybill = data?.waybill_number
    if (!waybill) {
      throw Object.assign(
        new Error(`Aramex did not return a waybill${data?.status_description ? `: ${data.status_description}` : ''}`),
        { status: 502 }
      )
    }
    return {
      trackingNumber: String(waybill),
      shipmentId: String(waybill),
      status: data.status_description || 'submitted',
      rate: null, // SubmitWaybill does not return the charge; the quote is persisted by the caller
      labelUrl: data.label_print || null,
      confirmed: true, // nService SubmitWaybill is synchronous — a returned waybill is a booked shipment
    }
  },

  /**
   * Track a waybill. Maps Aramex tracking_information into the shared shape.
   * @returns {{ status, events: [{status,message,location,timestamp}] }}
   */
  async trackShipment(waybillNumber) {
    const creds = await getCredentials()
    const data = await aramexFetch('/Json/JsonV1/GetWaybillTracking', { ...creds, waybill_number: waybillNumber })
    return normalizeTracking(data)
  },

  /**
   * Aramex returns the label URL at submit time; there is no documented
   * "get label by waybill" call. dispatchService serves the stored URL, so this
   * is a safety net that reports the label is unavailable for re-fetch.
   */
  async getLabel() {
    return { url: null, queued: false, note: 'Aramex returns the label URL when the waybill is created; it is stored on the order.' }
  },

  async getShipment(waybillNumber) {
    try {
      const t = await this.trackShipment(waybillNumber)
      return { waybill_number: waybillNumber, status: t.status, events: t.events }
    } catch { return null }
  },

  /** nService documents no cancellation endpoint. */
  async cancelShipment() {
    throw Object.assign(
      new Error('Aramex shipments cannot be cancelled through the nService API — cancel directly with Aramex.'),
      { status: 400 }
    )
  },

  /**
   * Lightweight auth check. nService has no dedicated ping, so we run a sample
   * domestic GetRate (Johannesburg → Cape Town) and read the outcome.
   * @returns {{ ok, message }}
   */
  async testConnection() {
    try {
      await getCredentials()
    } catch (err) {
      return { ok: false, message: err.message }
    }
    const creds = await getCredentials()
    try {
      const data = await aramexFetch('/Json/JsonV1/GetRate', {
        ...creds,
        sender_country_code: 'ZA', sender_suburb: 'Johannesburg', sender_postal_code: '2000',
        receiver_country_code: 'ZA', receiver_suburb: 'Cape Town', receiver_postal_code: '8001',
        payment_type: 'P', service_type: 'ONP', is_documents: false,
        require_insurance: false, insurance_value: 0,
        parcels: [{ weight: 1, length: 20, width: 15, height: 10, quantity: 1 }],
      })
      if (isAuthFailure(data)) return { ok: false, message: 'Aramex rejected the credentials. Check the email, password and account number.' }
      const rate = Number(data?.rate)
      if (rate > 0 || isSuccessCode(data?.status_code)) {
        return { ok: true, message: `Connected to Aramex${rate > 0 ? ` — sample rate R${rate.toFixed(2)}` : ''}.` }
      }
      return { ok: false, message: data?.status_description || 'Aramex did not return a rate for the test request.' }
    } catch (err) {
      if (err.status === 401) return { ok: false, message: 'Aramex rejected the credentials.' }
      return { ok: false, message: err.message || 'Could not reach Aramex.' }
    }
  },
}

// ── Normalizers (pure — unit-tested) ────────────────────────────────────────

/** Flatten GetRate Promise.allSettled results into the shared rate list. */
export function normalizeRates(results) {
  const out = []
  for (const r of results) {
    if (r.status !== 'fulfilled') continue
    const { svc, data } = r.value
    const price = Number(data?.rate)
    if (!(price > 0)) continue // not bookable / unavailable service — skip, don't fabricate
    out.push({
      service: ARAMEX_SERVICES[svc] || svc,
      serviceLevelCode: svc,
      price: round2(price),
      minDays: daysFromNow(data?.expected_delivery_date),
      maxDays: daysFromNow(data?.expected_delivery_date),
      rateId: null,
      providerName: 'Aramex',
      chargeableWeightKg: data?.chargeable_weight != null ? Number(data.chargeable_weight) : null,
    })
  }
  return out
}

const ARAMEX_KEYWORD_MAP = [
  [/delivered|pod|proof of delivery/i, 'DELIVERED'],
  [/out for delivery|with courier|on.?route/i, 'OUT_FOR_DELIVERY'],
  [/collected|picked up|received at origin|booked/i, 'PICKED_UP'],
  [/transit|hub|depot|sorting|received at|in.?transit|manifest/i, 'IN_TRANSIT'],
  [/return/i, 'RETURNED'],
  [/cancel/i, 'CANCELLED'],
  [/exception|failed|unsuccessful|held|hold/i, 'DELIVERY_FAILED'],
]

/** Map an Aramex event's free-text description to the internal status vocabulary. */
export function mapAramexStatus(text) {
  const s = (text || '').toString()
  for (const [re, status] of ARAMEX_KEYWORD_MAP) if (re.test(s)) return status
  return 'IN_TRANSIT'
}

/** Normalize a GetWaybillTracking response into { status, events }. */
export function normalizeTracking(data) {
  const list = Array.isArray(data?.tracking_information) ? data.tracking_information : []
  const events = list.map(e => {
    const text = e.customer_description || e.description || ''
    return {
      status: mapAramexStatus(text || e.tracking_code),
      message: (text || e.tracking_code || '').toString().slice(0, 300),
      location: [e.location, e.update_country].filter(Boolean).join(', ') || null,
      timestamp: e.action_date || null,
      raw: e.tracking_code || null,
    }
  })
  // Latest event (last in the list) drives the summary status.
  const last = events[events.length - 1]
  return { status: last?.status || 'IN_TRANSIT', events }
}

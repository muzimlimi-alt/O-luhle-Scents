/**
 * Shipping Engine — single source of truth for all shipping calculations.
 *
 * Two separate figures:
 *   Customer fee  — set by the destination's ShippingZone: baseRate +
 *                   surcharge, or R0 once the subtotal reaches freeAbove.
 *   Courier cost  — TOCA's internal cost, from the ShippingMethod pricing
 *                   below. The cheapest method serving the destination is
 *                   assigned to the order. Customers never see or pick it.
 *
 * Method pricing models (courier cost):
 *   FLAT         - fixed flatRate regardless of weight or order value
 *   FREE         - always R0
 *   THRESHOLD    - flatRate below freeAbove, R0 at or above freeAbove
 *   WEIGHT_BASED - step-tier table [{upToGrams, rate}] sorted ascending;
 *                  last tier covers everything above it. Ignores freeAbove.
 *   WEIGHT_TIERED - same tier table, but freeAbove makes it R0
 *   (both fall back to flatRate when no tiers are configured)
 *
 * DIM weight (volumetric): L(mm) x W(mm) x H(mm) / 5000 = grams
 * Billable weight = max(actualGrams, dimGrams)
 */

import prisma from './prisma.js'

// SA province codes
export const SA_PROVINCES = [
  { code: 'GP', name: 'Gauteng' },
  { code: 'WC', name: 'Western Cape' },
  { code: 'KZN', name: 'KwaZulu-Natal' },
  { code: 'EC', name: 'Eastern Cape' },
  { code: 'LP', name: 'Limpopo' },
  { code: 'MP', name: 'Mpumalanga' },
  { code: 'NW', name: 'North West' },
  { code: 'FS', name: 'Free State' },
  { code: 'NC', name: 'Northern Cape' },
]

const PROVINCE_BY_NAME = new Map(SA_PROVINCES.map(p => [p.name.toLowerCase(), p.code]))
const PROVINCE_CODES = new Set(SA_PROVINCES.map(p => p.code))

/**
 * Accepts a province code ("GP") or name ("Gauteng"), any case.
 * Methods and zones store codes; the storefront sends names.
 */
export function normaliseProvince(province) {
  if (!province) return undefined
  const raw = String(province).trim()
  const upper = raw.toUpperCase()
  if (PROVINCE_CODES.has(upper)) return upper
  return PROVINCE_BY_NAME.get(raw.toLowerCase()) ?? raw
}

const DOMESTIC_COUNTRIES = new Set(['', 'south africa', 'za', 'zaf', 'rsa'])

export function isDomestic(country) {
  return DOMESTIC_COUNTRIES.has(String(country ?? '').trim().toLowerCase())
}

// "P.O. Box 12", "PO Box", "Postbus", "Private Bag X3" — couriers can't deliver to these.
const PO_BOX_PATTERN = /\b(p\.?\s*o\.?\s*box|post\s*office\s*box|postbus|private\s*bag)\b/i

export function isPoBoxAddress(street) {
  return PO_BOX_PATTERN.test(String(street ?? ''))
}

/**
 * The cart as a parcel: billable weight (sum of max(actual, DIM) × qty) and
 * each item's dimensions, largest first, for fit checks. Summing per-unit
 * DIM weight overstates a multi-item parcel slightly; it errs toward
 * covering the courier charge rather than under-charging.
 *
 * @param {Array<{variantId: string, quantity: number}>} items
 * @returns {Promise<{ weightGrams: number, itemDims: number[][] }>}
 */
export async function cartParcel(items) {
  if (!Array.isArray(items) || items.length === 0) return { weightGrams: 0, itemDims: [] }
  const ids = items.map(i => i.variantId).filter(Boolean)
  const variants = await prisma.productVariant.findMany({
    where: { id: { in: ids } },
    select: { id: true, weightGrams: true, lengthMm: true, widthMm: true, heightMm: true },
  })
  const byId = new Map(variants.map(v => [v.id, v]))
  let weightGrams = 0
  const itemDims = []
  for (const item of items) {
    const v = byId.get(item.variantId)
    if (!v) continue
    const qty = Math.max(0, parseInt(item.quantity) || 0)
    weightGrams += billableWeightGrams(v.weightGrams, v.lengthMm, v.widthMm, v.heightMm) * qty
    if (qty > 0 && v.lengthMm && v.widthMm && v.heightMm) {
      itemDims.push([v.lengthMm, v.widthMm, v.heightMm].sort((a, b) => b - a))
    }
  }
  return { weightGrams, itemDims }
}

/**
 * Whether a method can carry this parcel to this address. Limits and parcel
 * data that are unknown don't exclude a method. Dimensions are checked per
 * item, with rotation; how items pack together is not modelled.
 */
function methodAccepts(method, { domestic, poBox, weightGrams, itemDims }) {
  if ((method.scope === 'INTERNATIONAL') === domestic) return false
  if (poBox && method.allowsPoBox === false) return false
  if (method.maxWeightGrams && weightGrams > method.maxWeightGrams) return false
  const limits = [method.maxLengthMm, method.maxWidthMm, method.maxHeightMm]
  if (limits.some(Boolean) && itemDims.length) {
    const max = limits.map(l => l || Infinity).sort((a, b) => b - a)
    if (itemDims.some(dims => dims.some((d, i) => d > max[i]))) return false
  }
  return true
}

/**
 * Calculate volumetric (DIM) weight in grams.
 * Returns null if any dimension is missing.
 */
export function dimWeightGrams(lengthMm, widthMm, heightMm) {
  if (!lengthMm || !widthMm || !heightMm) return null
  return Math.ceil((lengthMm * widthMm * heightMm) / 5000)
}

/**
 * Billable weight: max(actual, dim). Falls back to actual if no dims.
 */
export function billableWeightGrams(actualGrams, lengthMm, widthMm, heightMm) {
  const dim = dimWeightGrams(lengthMm, widthMm, heightMm)
  if (dim === null) return actualGrams || 0
  return Math.max(actualGrams || 0, dim)
}

// Tier values arrive from the admin form as strings; coerce before comparing.
function tierRate(weightRates, weightGrams, fallback) {
  const tiers = (Array.isArray(weightRates) ? weightRates : [])
    .map(t => ({ upToGrams: Number(t.upToGrams), rate: Number(t.rate) }))
    .filter(t => Number.isFinite(t.upToGrams) && Number.isFinite(t.rate))
    .sort((a, b) => a.upToGrams - b.upToGrams)
  if (tiers.length === 0) return fallback
  const matched = tiers.find(t => weightGrams <= t.upToGrams)
  return (matched ?? tiers[tiers.length - 1]).rate
}

/**
 * Compute price for a single ShippingMethod record.
 *
 * @param {object} method  - Prisma ShippingMethod row
 * @param {object} params  - { subtotal, weightGrams }
 * @returns {number}        - price in ZAR (number, not Decimal)
 */
function priceForMethod(method, { subtotal = 0, weightGrams = 0 }) {
  const base = Number(method.flatRate ?? 0)
  const freeAbove = method.freeAbove != null ? Number(method.freeAbove) : null

  let price = 0

  switch (method.pricingModel) {
    case 'FREE':
      price = 0
      break

    case 'THRESHOLD':
      if (freeAbove !== null && subtotal >= freeAbove) {
        price = 0
      } else {
        price = base
      }
      break

    case 'WEIGHT_BASED':
      price = tierRate(method.weightRates, weightGrams, base)
      break

    case 'WEIGHT_TIERED':
      price = tierRate(method.weightRates, weightGrams, base)
      if (freeAbove !== null && subtotal >= freeAbove) price = 0
      break

    case 'FLAT':
    default:
      price = base
      // Honour free-above even on FLAT methods
      if (freeAbove !== null && subtotal >= freeAbove) price = 0
      break
  }


  return Math.max(0, price)
}

/**
 * The zone that sets the customer fee, most specific first:
 *   1. province listed on the zone
 *   2. longest matching postal-code prefix within the country
 *   3. country-wide zone (no postal pattern)
 *   4. catch-all zone (no country, no postal pattern)
 * Expects a normalised province code.
 */
export async function matchZone(provinceCode, postalCode, country) {
  const zones = await prisma.shippingZone.findMany()
  const countryKey = (country || '').trim().toLowerCase()
  const postal = (postalCode || '').trim()
  const sameCountry = z => (z.country || '').trim().toLowerCase() === countryKey

  if (provinceCode) {
    const byProvince = zones.find(z =>
      Array.isArray(z.provinces) && z.provinces.map(normaliseProvince).includes(provinceCode))
    if (byProvince) return byProvince
  }

  if (postal) {
    const byPostal = zones
      .filter(z => z.postalPattern && sameCountry(z) && postal.startsWith(z.postalPattern))
      .sort((a, b) => b.postalPattern.length - a.postalPattern.length)[0]
    if (byPostal) return byPostal
  }

  return zones.find(z => !z.postalPattern && countryKey && sameCountry(z))
    ?? zones.find(z => !z.postalPattern && !(z.country || '').trim())
    ?? null
}

function zoneFee(zone, subtotal) {
  const freeAbove = zone.freeAbove != null ? Number(zone.freeAbove) : null
  if (freeAbove !== null && subtotal >= freeAbove) return 0
  return Math.max(0, Number(zone.baseRate ?? 0) + Number(zone.surcharge ?? 0))
}

/**
 * Methods with null / empty `provinces` are available everywhere.
 * Expects a normalised province code.
 */
function methodCoversProvince(method, provinceCode) {
  const codes = Array.isArray(method.provinces) ? method.provinces.map(normaliseProvince) : []
  if (codes.length === 0) return true
  if (!provinceCode) return true
  return codes.includes(provinceCode)
}

/**
 * Courier cost of every active method that can take this parcel to this
 * destination (province, country, P.O. box, parcel limits).
 */
async function quoteMethods({ country, province, street, subtotal = 0, weightGrams = 0, itemDims = [] }) {
  const provinceCode = normaliseProvince(province)
  const domestic = isDomestic(country)
  const parcel = { domestic, poBox: isPoBoxAddress(street), weightGrams, itemDims }
  const methods = await prisma.shippingMethod.findMany({
    where: { active: true },
    orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
  })
  return methods
    .filter(m => (!domestic || methodCoversProvince(m, provinceCode)) && methodAccepts(m, parcel))
    .map(m => ({ method: m, price: priceForMethod(m, { subtotal, weightGrams }) }))
}

// Cheapest wins; ties keep admin sort order.
function cheapest(quotes) {
  return quotes.reduce((best, q) => (q.price < best.price ? q : best))
}

/**
 * Active methods that can serve a destination and parcel, priced at TOCA's
 * courier cost.
 * Admin tooling only — never shown to customers.
 */
export async function getAvailableShippingMethods(params) {
  const quotes = await quoteMethods(params)
  return quotes.map(({ method: m, price }) => ({
    id: m.id,
    key: m.key,
    name: m.name,
    description: m.description,
    serviceLevel: m.serviceLevel,
    carrier: m.carrier,
    price,
    minDays: m.minDays ?? m.estimatedDays ?? null,
    maxDays: m.maxDays ?? m.estimatedDays ?? null,
    cutoffTime: m.cutoffTime,
    trackingUrlTemplate: m.trackingUrlTemplate,
  }))
}

/**
 * Customer shipping fee for a destination + the courier TOCA assigns.
 *
 * `methodKey` (admin tooling only) forces a courier if it is eligible;
 * otherwise the cheapest eligible method is used. When none is eligible the
 * order is flagged for manual courier assignment — the customer fee still
 * comes from the zone. With no matching zone the courier's cost is charged,
 * so a store with methods but no zones still charges something sensible.
 *
 * @returns {Promise<{ cost: number, methodId: string|null, snapshot: object }>}
 */
export async function calculateShippingForMethod({ methodKey, country, province, postalCode, street, subtotal = 0, weightGrams = 0, itemDims = [] }) {
  const provinceCode = normaliseProvince(province)
  const [quotes, zone] = await Promise.all([
    quoteMethods({ country, province: provinceCode, street, subtotal, weightGrams, itemDims }),
    matchZone(provinceCode, postalCode, country),
  ])

  let courier = null
  if (methodKey) courier = quotes.find(q => q.method.key === methodKey) ?? null
  if (!courier && quotes.length > 0) courier = cheapest(quotes)

  const cost = zone ? zoneFee(zone, subtotal) : (courier?.price ?? 0)
  const m = courier?.method

  return {
    cost,
    methodId: m?.id ?? null,
    snapshot: {
      customerFee: cost,
      feeSource: zone ? 'ZONE' : courier ? 'METHOD' : 'NONE',
      courierStatus: courier ? 'ASSIGNED' : 'NEEDS_MANUAL_ASSIGNMENT',
      zoneId: zone?.id ?? null,
      zoneName: zone?.name ?? null,
      key: m?.key ?? null,
      name: m?.name ?? null,
      serviceLevel: m?.serviceLevel ?? null,
      carrier: m?.carrier ?? null,
      pricingModel: m?.pricingModel ?? null,
      courierCost: courier?.price ?? null,
      billableWeightGrams: weightGrams,
      minDays: m ? (m.minDays ?? m.estimatedDays ?? null) : null,
      maxDays: m ? (m.maxDays ?? m.estimatedDays ?? null) : null,
    },
  }
}

/**
 * Convenience wrapper: customer fee only.
 */
export async function calculateShipping(country, postalCode, subtotal, { province, methodKey, weightGrams } = {}) {
  const { cost } = await calculateShippingForMethod({ methodKey, country, province, postalCode, subtotal, weightGrams })
  return cost
}

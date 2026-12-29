/**
 * Admin Shipping Routes — /api/admin/shipping
 *
 * Mounted at /api/admin/shipping in index.js.
 * Mount requires any admin role; each route checks the shipping:* permission.
 *
 * Resources:
 *   /methods          - ShippingMethod CRUD
 *   /zones            - ShippingZone CRUD
 *   /collection-points - CollectionPoint CRUD
 *   /calculate        - Live cost calculation (for admin preview)
 *   /provinces        - SA province list (static lookup)
 */

import { Router } from 'express'
import prisma from '../lib/prisma.js'
import { requirePerm } from '../middleware/auth.js'
import {
  getRatesForOrder,
  bookShipment,
  refreshShipmentStatus,
  getShipmentLabel,
  cancelShipment,
  syncBobgoShipment,
} from '../lib/dispatchService.js'

const router = Router()

const SA_PROVINCES = [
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

const SERVICE_LEVELS = ['STANDARD', 'EXPRESS', 'SAME_DAY', 'ECONOMY', 'CLICK_COLLECT', 'LOCAL_DELIVERY']
const CARRIERS = ['MANUAL', 'TCG', 'ARAMEX', 'PAXI', 'PARGO', 'BOBGO', 'RAM', 'FASTWAY', 'DPD']
const PRICING_MODELS = ['FLAT', 'FREE', 'THRESHOLD', 'WEIGHT_BASED', 'WEIGHT_TIERED']
const SCOPES = ['DOMESTIC', 'INTERNATIONAL']
const LIMIT_FIELDS = ['maxWeightGrams', 'maxLengthMm', 'maxWidthMm', 'maxHeightMm']

// '' / null -> null; otherwise a non-negative integer, or undefined if invalid.
function optionalCount(value) {
  if (value === null || value === '') return null
  const n = Number(value)
  return Number.isInteger(n) && n >= 0 ? n : undefined
}

// Validates the eligibility fields present in `body`; returns { data } or { error }.
function eligibilityData(body) {
  const data = {}
  if (body.scope !== undefined) {
    if (!SCOPES.includes(body.scope)) return { error: `Invalid scope. Must be one of: ${SCOPES.join(', ')}` }
    data.scope = body.scope
  }
  if (body.allowsPoBox !== undefined) data.allowsPoBox = !!body.allowsPoBox
  for (const field of LIMIT_FIELDS) {
    if (body[field] === undefined) continue
    const n = optionalCount(body[field])
    if (n === undefined) return { error: `${field} must be a whole number of 0 or more` }
    data[field] = n || null
  }
  return { data }
}

// ── Provinces (static lookup) ─────────────────────────────────────────────────

router.get('/provinces', requirePerm('shipping', 'read'), (req, res) => {
  res.json(SA_PROVINCES)
})

// ── Service Levels enum ───────────────────────────────────────────────────────

router.get('/enums', requirePerm('shipping', 'read'), (req, res) => {
  res.json({ SERVICE_LEVELS, CARRIERS, PRICING_MODELS, SCOPES })
})

// ── Shipping Methods ──────────────────────────────────────────────────────────

router.get('/methods', requirePerm('shipping', 'read'), async (req, res, next) => {
  try {
    const methods = await prisma.shippingMethod.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    })
    res.json(methods)
  } catch (err) { next(err) }
})

router.post('/methods', requirePerm('shipping', 'write'), async (req, res, next) => {
  try {
    const {
      key, name, description, serviceLevel = 'STANDARD', carrier = 'MANUAL',
      pricingModel = 'FLAT', flatRate = 0, freeAbove, weightRates,
      minDays, maxDays, cutoffTime, provinces, trackingUrlTemplate,
      estimatedDays, sortOrder = 0, active = true,
    } = req.body

    if (!key || !name) return res.status(400).json({ error: 'key and name are required' })
    if (!SERVICE_LEVELS.includes(serviceLevel)) return res.status(400).json({ error: `Invalid serviceLevel. Must be one of: ${SERVICE_LEVELS.join(', ')}` })
    if (!PRICING_MODELS.includes(pricingModel)) return res.status(400).json({ error: `Invalid pricingModel. Must be one of: ${PRICING_MODELS.join(', ')}` })
    const eligibility = eligibilityData(req.body)
    if (eligibility.error) return res.status(400).json({ error: eligibility.error })

    const method = await prisma.shippingMethod.create({
      data: {
        key: key.toLowerCase().replace(/\s+/g, '-'),
        name, description, serviceLevel, carrier, pricingModel,
        flatRate: parseFloat(flatRate) || 0,
        freeAbove: freeAbove != null ? parseFloat(freeAbove) : null,
        weightRates: weightRates || null,
        minDays: optionalCount(minDays ?? null) ?? null,
        maxDays: optionalCount(maxDays ?? null) ?? null,
        cutoffTime: cutoffTime || null,
        provinces: provinces || null,
        trackingUrlTemplate: trackingUrlTemplate || null,
        estimatedDays: estimatedDays ? parseInt(estimatedDays) : null,
        sortOrder: parseInt(sortOrder) || 0,
        active,
        ...eligibility.data,
      },
    })

    await prisma.auditLog.create({
      data: {
        adminUserId: req.adminId,
        action: 'CREATE_SHIPPING_METHOD',
        entity: 'ShippingMethod',
        entityId: method.id,
        details: { key: method.key, name: method.name, serviceLevel, pricingModel },
      },
    })

    res.status(201).json(method)
  } catch (err) {
    if (err.code === 'P2002') return res.status(409).json({ error: 'A shipping method with that key already exists' })
    next(err)
  }
})

router.patch('/methods/:id', requirePerm('shipping', 'write'), async (req, res, next) => {
  try {
    const {
      name, description, serviceLevel, carrier, pricingModel,
      flatRate, freeAbove, weightRates, minDays, maxDays, cutoffTime,
      provinces, trackingUrlTemplate, estimatedDays, sortOrder, active,
    } = req.body

    const data = {}
    if (name !== undefined) data.name = name
    if (description !== undefined) data.description = description
    if (serviceLevel !== undefined) {
      if (!SERVICE_LEVELS.includes(serviceLevel)) return res.status(400).json({ error: `Invalid serviceLevel` })
      data.serviceLevel = serviceLevel
    }
    if (carrier !== undefined) data.carrier = carrier
    if (pricingModel !== undefined) {
      if (!PRICING_MODELS.includes(pricingModel)) return res.status(400).json({ error: `Invalid pricingModel` })
      data.pricingModel = pricingModel
    }
    if (flatRate !== undefined) data.flatRate = parseFloat(flatRate) || 0
    if (freeAbove !== undefined) data.freeAbove = freeAbove != null ? parseFloat(freeAbove) : null
    if (weightRates !== undefined) data.weightRates = weightRates
    if (minDays !== undefined) data.minDays = minDays != null ? parseInt(minDays) : null
    if (maxDays !== undefined) data.maxDays = maxDays != null ? parseInt(maxDays) : null
    if (cutoffTime !== undefined) data.cutoffTime = cutoffTime || null
    if (provinces !== undefined) data.provinces = provinces
    if (trackingUrlTemplate !== undefined) data.trackingUrlTemplate = trackingUrlTemplate || null
    if (estimatedDays !== undefined) data.estimatedDays = estimatedDays != null ? parseInt(estimatedDays) : null
    if (sortOrder !== undefined) data.sortOrder = parseInt(sortOrder) || 0
    if (active !== undefined) data.active = active
    const eligibility = eligibilityData(req.body)
    if (eligibility.error) return res.status(400).json({ error: eligibility.error })
    Object.assign(data, eligibility.data)

    const method = await prisma.shippingMethod.update({
      where: { id: req.params.id },
      data,
    })

    await prisma.auditLog.create({
      data: {
        adminUserId: req.adminId,
        action: 'UPDATE_SHIPPING_METHOD',
        entity: 'ShippingMethod',
        entityId: method.id,
        details: data,
      },
    })

    res.json(method)
  } catch (err) {
    if (err.code === 'P2025') return res.status(404).json({ error: 'Shipping method not found' })
    next(err)
  }
})

router.delete('/methods/:id', requirePerm('shipping', 'delete'), async (req, res, next) => {
  try {
    // Soft-delete: set active = false (preserves historical order references)
    const method = await prisma.shippingMethod.update({
      where: { id: req.params.id },
      data: { active: false },
    })
    await prisma.auditLog.create({
      data: {
        adminUserId: req.adminId,
        action: 'DISABLE_SHIPPING_METHOD',
        entity: 'ShippingMethod',
        entityId: method.id,
        details: { key: method.key, name: method.name },
      },
    })
    res.json({ ok: true })
  } catch (err) {
    if (err.code === 'P2025') return res.status(404).json({ error: 'Shipping method not found' })
    next(err)
  }
})

// ── Shipping Zones ────────────────────────────────────────────────────────────

router.get('/zones', requirePerm('shipping', 'read'), async (req, res, next) => {
  try {
    const zones = await prisma.shippingZone.findMany({ orderBy: { name: 'asc' } })
    res.json(zones)
  } catch (err) { next(err) }
})

router.post('/zones', requirePerm('shipping', 'write'), async (req, res, next) => {
  try {
    const { name, country, postalPattern, provinces, baseRate, freeAbove, surcharge = 0 } = req.body
    if (!name) return res.status(400).json({ error: 'name is required' })

    const zone = await prisma.shippingZone.create({
      data: {
        name,
        country: country || null,
        postalPattern: postalPattern || null,
        provinces: provinces || null,
        baseRate: parseFloat(baseRate) || 0,
        freeAbove: freeAbove != null ? parseFloat(freeAbove) : null,
        surcharge: parseFloat(surcharge) || 0,
      },
    })
    await prisma.auditLog.create({
      data: { adminUserId: req.adminId, action: 'CREATE_SHIPPING_ZONE', entity: 'ShippingZone', entityId: zone.id, details: { name } },
    })
    res.status(201).json(zone)
  } catch (err) {
    if (err.code === 'P2002') return res.status(409).json({ error: 'A zone with that name already exists' })
    next(err)
  }
})

router.patch('/zones/:id', requirePerm('shipping', 'write'), async (req, res, next) => {
  try {
    const { name, country, postalPattern, provinces, baseRate, freeAbove, surcharge } = req.body
    const data = {}
    if (name !== undefined) data.name = name
    if (country !== undefined) data.country = country || null
    if (postalPattern !== undefined) data.postalPattern = postalPattern || null
    if (provinces !== undefined) data.provinces = provinces
    if (baseRate !== undefined) data.baseRate = parseFloat(baseRate) || 0
    if (freeAbove !== undefined) data.freeAbove = freeAbove != null ? parseFloat(freeAbove) : null
    if (surcharge !== undefined) data.surcharge = parseFloat(surcharge) || 0

    const zone = await prisma.shippingZone.update({ where: { id: req.params.id }, data })
    await prisma.auditLog.create({
      data: { adminUserId: req.adminId, action: 'UPDATE_SHIPPING_ZONE', entity: 'ShippingZone', entityId: zone.id, details: data },
    })
    res.json(zone)
  } catch (err) {
    if (err.code === 'P2025') return res.status(404).json({ error: 'Zone not found' })
    next(err)
  }
})

router.delete('/zones/:id', requirePerm('shipping', 'delete'), async (req, res, next) => {
  try {
    await prisma.shippingZone.delete({ where: { id: req.params.id } })
    res.json({ ok: true })
  } catch (err) {
    if (err.code === 'P2025') return res.status(404).json({ error: 'Zone not found' })
    next(err)
  }
})

// ── Collection Points ─────────────────────────────────────────────────────────

router.get('/collection-points', requirePerm('shipping', 'read'), async (req, res, next) => {
  try {
    const points = await prisma.collectionPoint.findMany({ orderBy: { name: 'asc' } })
    res.json(points)
  } catch (err) { next(err) }
})

router.post('/collection-points', requirePerm('shipping', 'write'), async (req, res, next) => {
  try {
    const { name, addressLine1, addressLine2, city, province, postalCode, phone, openingHours, instructions, active = true } = req.body
    if (!name || !addressLine1 || !city || !province || !postalCode) {
      return res.status(400).json({ error: 'name, addressLine1, city, province and postalCode are required' })
    }
    const point = await prisma.collectionPoint.create({
      data: { name, addressLine1, addressLine2: addressLine2 || null, city, province, postalCode, phone: phone || null, openingHours: openingHours || null, instructions: instructions || null, active },
    })
    await prisma.auditLog.create({
      data: { adminUserId: req.adminId, action: 'CREATE_COLLECTION_POINT', entity: 'CollectionPoint', entityId: point.id, details: { name, city, province } },
    })
    res.status(201).json(point)
  } catch (err) { next(err) }
})

router.patch('/collection-points/:id', requirePerm('shipping', 'write'), async (req, res, next) => {
  try {
    const { name, addressLine1, addressLine2, city, province, postalCode, phone, openingHours, instructions, active } = req.body
    const data = {}
    if (name !== undefined) data.name = name
    if (addressLine1 !== undefined) data.addressLine1 = addressLine1
    if (addressLine2 !== undefined) data.addressLine2 = addressLine2 || null
    if (city !== undefined) data.city = city
    if (province !== undefined) data.province = province
    if (postalCode !== undefined) data.postalCode = postalCode
    if (phone !== undefined) data.phone = phone || null
    if (openingHours !== undefined) data.openingHours = openingHours || null
    if (instructions !== undefined) data.instructions = instructions || null
    if (active !== undefined) data.active = active

    const point = await prisma.collectionPoint.update({ where: { id: req.params.id }, data })
    res.json(point)
  } catch (err) {
    if (err.code === 'P2025') return res.status(404).json({ error: 'Collection point not found' })
    next(err)
  }
})

router.delete('/collection-points/:id', requirePerm('shipping', 'delete'), async (req, res, next) => {
  try {
    await prisma.collectionPoint.update({ where: { id: req.params.id }, data: { active: false } })
    res.json({ ok: true })
  } catch (err) {
    if (err.code === 'P2025') return res.status(404).json({ error: 'Collection point not found' })
    next(err)
  }
})

// ── Admin price calculator (preview tool) ────────────────────────────────────

router.post('/calculate', requirePerm('shipping', 'read'), async (req, res, next) => {
  try {
    const { country = 'South Africa', province, postalCode, subtotal = 0, weightGrams = 0, methodKey } = req.body
    const { getAvailableShippingMethods, calculateShippingForMethod } = await import('../lib/shippingEngine.js')

    if (methodKey) {
      const result = await calculateShippingForMethod({ methodKey, country, province, postalCode, subtotal, weightGrams })
      return res.json(result)
    }

    const methods = await getAvailableShippingMethods({ country, province, postalCode, subtotal, weightGrams })
    res.json({ methods })
  } catch (err) { next(err) }
})

// ── Provider-neutral dispatch ────────────────────────────────────────────────
// Rates/booking/label/cancel across every configured courier (TCG, Bob Go, …).
// A provider's own auth/config failure is a gateway problem, never the admin's
// session, so it is mapped to a safe 4xx/502 here — a raw 401/403 would make the
// dashboard force-log-out the admin.

function sendDispatchError(res, err) {
  const s = err?.status
  if (s === 400 || s === 404 || s === 409 || s === 503) return res.status(s).json({ error: err.message })
  if (s === 401 || s === 403) {
    return res.status(502).json({ error: 'A courier rejected its API key. Check it under Shipping → Integrations.' })
  }
  return res.status(502).json({ error: (err?.message || 'Courier service unavailable').slice(0, 300) })
}

// POST /rates — quote every configured provider for an order
router.post('/rates', requirePerm('shipping', 'read'), async (req, res) => {
  try {
    const { orderId } = req.body
    if (!orderId) return res.status(400).json({ error: 'orderId is required' })
    res.json(await getRatesForOrder(orderId))
  } catch (err) { sendDispatchError(res, err) }
})

// POST /shipments — book a shipment through the explicitly selected provider
router.post('/shipments', requirePerm('shipping', 'write'), async (req, res) => {
  try {
    const { orderId, provider, serviceLevelCode, providerSlug, rateId, specialInstructions, declaredValue } = req.body
    if (!orderId) return res.status(400).json({ error: 'orderId is required' })
    if (!provider) return res.status(400).json({ error: 'provider is required' })
    res.json(await bookShipment({
      orderId, provider, serviceLevelCode, providerSlug, rateId,
      specialInstructions, declaredValue, adminId: req.adminId,
    }))
  } catch (err) { sendDispatchError(res, err) }
})

// POST /shipments/:orderId/status — refresh an async (Bob Go) booking outcome
router.post('/shipments/:orderId/status', requirePerm('shipping', 'read'), async (req, res) => {
  try {
    res.json(await refreshShipmentStatus(req.params.orderId, req.adminId))
  } catch (err) { sendDispatchError(res, err) }
})

// GET /shipments/:orderId/label — provider-neutral waybill/label URL
router.get('/shipments/:orderId/label', requirePerm('shipping', 'read'), async (req, res) => {
  try {
    res.json(await getShipmentLabel(req.params.orderId))
  } catch (err) { sendDispatchError(res, err) }
})

// POST /shipments/:orderId/cancel — cancel through the shipment's own provider
router.post('/shipments/:orderId/cancel', requirePerm('shipping', 'write'), async (req, res) => {
  try {
    res.json(await cancelShipment(req.params.orderId, req.adminId))
  } catch (err) { sendDispatchError(res, err) }
})

// POST /shipments/:orderId/sync — pull Bob Go's authoritative tracking timeline
// (the same sync the webhook runs), for manual refresh from the admin UI.
router.post('/shipments/:orderId/sync', requirePerm('shipping', 'read'), async (req, res) => {
  try {
    res.json(await syncBobgoShipment(req.params.orderId))
  } catch (err) { sendDispatchError(res, err) }
})

export default router

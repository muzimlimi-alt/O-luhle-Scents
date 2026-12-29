/**
 * Admin Bob Go Routes — /api/admin/bobgo
 *
 * Bob Go is a multi-courier aggregator (independent of Shiplogic/TCG). These
 * endpoints let an admin verify the connection from the Shipping → Integrations
 * tab without leaving the portal.
 *
 *   POST /test — verify the stored key + environment, and (best-effort) quote a
 *                sample rate from the active collection point.
 *
 * The API key and environment are read by the adapter from GlobalSetting
 * (bobgo_api_key / bobgo_environment), which the Integrations UI saves via the
 * shared settings endpoint — so nothing secret is passed through here.
 */

import { Router } from 'express'
import prisma from '../lib/prisma.js'
import { requirePerm } from '../middleware/auth.js'
import bobgo from '../lib/couriers/bobgo.js'

const router = Router()

// Resolve the shipment origin the same way the TCG dispatch does: the active
// collection point first, then a configured warehouse address. Returns null if
// neither exists (the connection test still runs, just without a rate quote).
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
      localArea: point.city,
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
  return null
}

// POST /test — verify connectivity and (best-effort) quote a sample rate.
router.post('/test', requirePerm('shipping', 'read'), async (req, res, next) => {
  try {
    const conn = await bobgo.testConnection()
    if (!conn.ok) {
      return res.json({ ok: false, environment: conn.environment, message: conn.message })
    }

    // Best-effort sample quote so the admin sees live providers, not just "auth ok".
    let rateCount = null
    let cheapest = null
    let rateNote = null
    try {
      const collectionAddress = await getCollectionAddress()
      if (!collectionAddress) {
        rateNote = 'Add an active collection point to see a sample rate.'
      } else {
        const rates = await bobgo.getRates({
          collectionAddress,
          deliveryAddress: {
            street: '1 Jan Smuts Avenue',
            localArea: 'Braamfontein',
            city: 'Johannesburg',
            province: 'Gauteng',
            postalCode: '2001',
            country: 'ZA',
          },
          parcels: [{ description: 'Fragrance products', lengthCm: 20, widthCm: 15, heightCm: 10, weightKg: 1 }],
          declaredValue: 500,
        })
        rateCount = rates.length
        if (rates.length) {
          const c = rates[0]
          cheapest = { providerName: c.providerName, service: c.service, price: c.price }
        }
      }
    } catch (rateErr) {
      // Connection is fine; a rate-quote hiccup shouldn't fail the whole test.
      rateNote = `Connected, but a sample rate could not be fetched: ${rateErr.message}`
    }

    return res.json({
      ok: true,
      environment: conn.environment,
      message: conn.message,
      rateCount,
      cheapest,
      rateNote,
    })
  } catch (err) {
    next(err)
  }
})

export default router

// Promotions — discount rules engine CRUD + public sale API.
//
// Public:  GET /sale           → products with active promotions
//          GET /sale/:slug     → single promotion detail
//          POST /validate-code → validate a promo code
//          GET /product/:id    → promotion info for a specific product
//
// Admin:   GET /               → list all promotions
//          GET /:id            → single promotion detail
//          POST /              → create
//          PATCH /:id          → update
//          DELETE /:id         → delete
//          POST /:id/products  → set product targeting
//          POST /:id/categories → set category targeting
//          POST /:id/collections → set collection targeting

import { Router } from 'express'
import prisma from '../lib/prisma.js'
import { requirePerm, getAdminFromRequest } from '../middleware/auth.js'
import {
  getSaleProducts,
  getActivePromotions,
  promotionAppliesToProduct,
  calculateDiscount,
  resolveProductPromotion,
  validatePromoCode,
} from '../lib/promotionEngine.js'
import { suggestCampaignsForPromotion } from '../lib/marketingContext.js'

const router = Router()

// ── helpers ────────────────────────────────────────────────────────────────

function slugify(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

function promotionStatus(promo) {
  const now = new Date()
  if (promo.status === 'ARCHIVED') return 'archived'
  if (promo.status === 'PAUSED') return 'paused'
  if (promo.status === 'DRAFT') return 'draft'
  const start = new Date(promo.startsAt)
  if (now < start) return 'scheduled'
  if (promo.endsAt && now >= new Date(promo.endsAt)) return 'expired'
  if (promo.usageLimit != null && promo.usedCount >= promo.usageLimit) return 'expired'
  return 'active'
}

async function audit(action, adminId, targetId, before, after) {
  try {
    await prisma.auditLog.create({
      data: {
        action,
        entity: 'Promotion',
        entityId: targetId || null,
        adminUserId: adminId || null,
        details: {
          ...(before ? { before: JSON.parse(JSON.stringify(before)) } : {}),
          ...(after ? { after: JSON.parse(JSON.stringify(after)) } : {}),
        },
      },
    })
  } catch (err) {
    console.error('[promotions] audit log failed:', err.message)
  }
}

const PROMO_INCLUDE = {
  products: { include: { product: { select: { id: true, name: true, primaryImage: true } } } },
  categories: { include: { category: { select: { id: true, name: true, slug: true } } } },
  collections: { include: { collection: { select: { id: true, name: true, slug: true } } } },
  campaign: { select: { id: true, name: true } },
  _count: { select: { usages: true } },
}

// ── public routes ─────────────────────────────────────────────────────────

router.get('/sale', async (req, res, next) => {
  try {
    const { page = 1, limit = 24, category, sort = 'discount' } = req.query
    const result = await getSaleProducts({
      page: parseInt(page, 10),
      limit: Math.min(parseInt(limit, 10) || 24, 100),
      categoryId: category || undefined,
      sort,
    })
    res.json(result)
  } catch (err) { next(err) }
})

router.get('/sale/:slug', async (req, res, next) => {
  try {
    const promo = await prisma.promotion.findUnique({
      where: { slug: req.params.slug },
      select: {
        id: true, name: true, slug: true, publicLabel: true, description: true,
        promotionType: true, discountType: true, discountValue: true,
        startsAt: true, endsAt: true, status: true,
      },
    })
    if (!promo) return res.status(404).json({ error: 'Promotion not found' })
    const status = promotionStatus(promo)
    if (status !== 'active') return res.status(404).json({ error: 'Promotion not found' })
    res.json({ ...promo, computedStatus: status })
  } catch (err) { next(err) }
})

router.post('/validate-code', async (req, res, next) => {
  try {
    const { code, subtotal = 0, customerId } = req.body
    const result = await validatePromoCode(code, Number(subtotal), customerId)
    res.json(result)
  } catch (err) { next(err) }
})

// Bulk: returns promo info for multiple products at once (for enriching product grids)
router.post('/bulk-check', async (req, res, next) => {
  try {
    const { productIds } = req.body
    if (!Array.isArray(productIds) || productIds.length === 0) return res.json({})
    const limited = productIds.slice(0, 200)

    // Batch fetch cheapest variants for all products
    const variants = await prisma.productVariant.findMany({
      where: { productId: { in: limited } },
      orderBy: { price: 'asc' },
      include: { product: { select: { categoryId: true, collections: { select: { collectionId: true } } } } },
    })
    // Keep only cheapest per product
    const cheapestByProduct = new Map()
    for (const v of variants) {
      if (!cheapestByProduct.has(v.productId)) cheapestByProduct.set(v.productId, v)
    }

    // Load active promotions once
    const promos = await getActivePromotions()
    const results = {}

    for (const [pid, variant] of cheapestByProduct) {
      const originalPrice = Number(variant.price)
      const categoryId = variant.product?.categoryId
      const collectionIds = (variant.product?.collections || []).map(c => c.collectionId)
      let bestDiscount = 0
      let bestPromo = null

      for (const promo of promos) {
        if (promo.promotionType === 'CODE') continue
        if (!promotionAppliesToProduct(promo, pid, categoryId, collectionIds)) continue
        const d = calculateDiscount(promo, originalPrice)
        if (d > bestDiscount) { bestDiscount = d; bestPromo = promo }
      }

      if (bestDiscount > 0 && bestPromo) {
        results[pid] = {
          effectivePrice: Math.round((originalPrice - bestDiscount) * 100) / 100,
          originalPrice,
          discount: bestDiscount,
          discountPercent: Math.round((bestDiscount / originalPrice) * 100),
          promotionName: bestPromo.name,
          promotionLabel: bestPromo.publicLabel,
          endsAt: bestPromo.endsAt,
        }
      }
    }
    res.json(results)
  } catch (err) { next(err) }
})

router.get('/product/:id', async (req, res, next) => {
  try {
    const variant = await prisma.productVariant.findFirst({
      where: { productId: req.params.id },
      orderBy: { price: 'asc' },
    })
    if (!variant) return res.json({ promotion: null })
    const result = await resolveProductPromotion(variant.id)
    res.json(result || { promotion: null })
  } catch (err) { next(err) }
})

// ── admin routes ──────────────────────────────────────────────────────────

router.get('/', requirePerm('campaigns', 'read'), async (req, res, next) => {
  try {
    const promos = await prisma.promotion.findMany({
      include: PROMO_INCLUDE,
      orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
    })
    res.json(promos.map(p => ({ ...p, computedStatus: promotionStatus(p) })))
  } catch (err) { next(err) }
})

router.get('/:id', requirePerm('campaigns', 'read'), async (req, res, next) => {
  try {
    const promo = await prisma.promotion.findUnique({
      where: { id: req.params.id },
      include: PROMO_INCLUDE,
    })
    if (!promo) return res.status(404).json({ error: 'Promotion not found' })
    res.json({ ...promo, computedStatus: promotionStatus(promo) })
  } catch (err) { next(err) }
})

router.post('/', requirePerm('campaigns', 'write'), async (req, res, next) => {
  try {
    const admin = getAdminFromRequest(req)
    const {
      name, description, publicLabel, promotionType, discountType,
      discountValue, maxDiscount, startsAt, endsAt, minSpend, minQuantity,
      usageLimit, perCustomerLimit, code, priority, stackPolicy,
      excludeSaleItems, campaignId, status,
    } = req.body

    if (!name?.trim()) return res.status(400).json({ error: 'Name is required' })
    if (!promotionType) return res.status(400).json({ error: 'Promotion type is required' })
    if (!discountType) return res.status(400).json({ error: 'Discount type is required' })
    if (discountValue == null || Number(discountValue) <= 0) {
      return res.status(400).json({ error: 'Discount value must be positive' })
    }
    if (discountType === 'PERCENTAGE' && Number(discountValue) > 100) {
      return res.status(400).json({ error: 'Percentage discount cannot exceed 100%' })
    }
    if (!startsAt) return res.status(400).json({ error: 'Start date is required' })

    let slug = slugify(name)
    const existing = await prisma.promotion.findUnique({ where: { slug } })
    if (existing) slug = `${slug}-${Date.now()}`

    const promo = await prisma.promotion.create({
      data: {
        name: name.trim(),
        slug,
        description: description || null,
        publicLabel: publicLabel || null,
        status: status || 'DRAFT',
        promotionType,
        discountType,
        discountValue: Number(discountValue),
        maxDiscount: maxDiscount != null ? Number(maxDiscount) : null,
        startsAt: new Date(startsAt),
        endsAt: endsAt ? new Date(endsAt) : null,
        minSpend: minSpend != null ? Number(minSpend) : null,
        minQuantity: minQuantity != null ? parseInt(minQuantity, 10) : null,
        usageLimit: usageLimit != null ? parseInt(usageLimit, 10) : null,
        perCustomerLimit: perCustomerLimit != null ? parseInt(perCustomerLimit, 10) : null,
        code: code ? code.toUpperCase().trim() : null,
        priority: parseInt(priority, 10) || 0,
        stackPolicy: stackPolicy || 'NONE',
        excludeSaleItems: excludeSaleItems || false,
        campaignId: campaignId || null,
      },
      include: PROMO_INCLUDE,
    })

    await audit('promotion.create', admin?.id, promo.id, null, promo)
    res.status(201).json({ ...promo, computedStatus: promotionStatus(promo) })
  } catch (err) {
    if (err.code === 'P2002' && err.meta?.target?.includes('code')) {
      return res.status(409).json({ error: 'A promotion with this code already exists' })
    }
    next(err)
  }
})

router.patch('/:id', requirePerm('campaigns', 'write'), async (req, res, next) => {
  try {
    const admin = getAdminFromRequest(req)
    const before = await prisma.promotion.findUnique({ where: { id: req.params.id } })
    if (!before) return res.status(404).json({ error: 'Promotion not found' })

    const data = {}
    const fields = [
      'name', 'description', 'publicLabel', 'promotionType', 'discountType',
      'stackPolicy', 'excludeSaleItems', 'campaignId', 'status',
    ]
    for (const f of fields) {
      if (req.body[f] !== undefined) data[f] = req.body[f]
    }
    const numericFields = ['discountValue', 'maxDiscount', 'minSpend']
    for (const f of numericFields) {
      if (req.body[f] !== undefined) data[f] = req.body[f] != null ? Number(req.body[f]) : null
    }
    const intFields = ['minQuantity', 'usageLimit', 'perCustomerLimit', 'priority']
    for (const f of intFields) {
      if (req.body[f] !== undefined) data[f] = req.body[f] != null ? parseInt(req.body[f], 10) : null
    }
    if (req.body.startsAt !== undefined) data.startsAt = new Date(req.body.startsAt)
    if (req.body.endsAt !== undefined) data.endsAt = req.body.endsAt ? new Date(req.body.endsAt) : null
    if (req.body.code !== undefined) data.code = req.body.code ? req.body.code.toUpperCase().trim() : null

    if (data.name && data.name !== before.name) {
      let slug = slugify(data.name)
      const dup = await prisma.promotion.findUnique({ where: { slug } })
      if (dup && dup.id !== req.params.id) slug = `${slug}-${Date.now()}`
      data.slug = slug
    }

    // Validation
    if (data.discountType === 'PERCENTAGE' && data.discountValue > 100) {
      return res.status(400).json({ error: 'Percentage discount cannot exceed 100%' })
    }

    const updated = await prisma.promotion.update({
      where: { id: req.params.id },
      data,
      include: PROMO_INCLUDE,
    })

    await audit('promotion.update', admin?.id, updated.id, before, updated)
    res.json({ ...updated, computedStatus: promotionStatus(updated) })
  } catch (err) {
    if (err.code === 'P2002' && err.meta?.target?.includes('code')) {
      return res.status(409).json({ error: 'A promotion with this code already exists' })
    }
    next(err)
  }
})

router.delete('/:id', requirePerm('campaigns', 'delete'), async (req, res, next) => {
  try {
    const admin = getAdminFromRequest(req)
    const before = await prisma.promotion.findUnique({ where: { id: req.params.id } })
    if (!before) return res.status(404).json({ error: 'Promotion not found' })

    await prisma.promotion.delete({ where: { id: req.params.id } })
    await audit('promotion.delete', admin?.id, req.params.id, before, null)
    res.json({ deleted: true })
  } catch (err) { next(err) }
})

// ── targeting endpoints ───────────────────────────────────────────────────

router.post('/:id/products', requirePerm('campaigns', 'write'), async (req, res, next) => {
  try {
    const { productIds } = req.body
    if (!Array.isArray(productIds)) return res.status(400).json({ error: 'productIds must be an array' })

    await prisma.promotionProduct.deleteMany({ where: { promotionId: req.params.id } })
    if (productIds.length > 0) {
      await prisma.promotionProduct.createMany({
        data: productIds.map(pid => ({ promotionId: req.params.id, productId: pid })),
        skipDuplicates: true,
      })
    }

    const promo = await prisma.promotion.findUnique({
      where: { id: req.params.id },
      include: PROMO_INCLUDE,
    })
    res.json({ ...promo, computedStatus: promotionStatus(promo) })
  } catch (err) { next(err) }
})

router.post('/:id/categories', requirePerm('campaigns', 'write'), async (req, res, next) => {
  try {
    const { categoryIds } = req.body
    if (!Array.isArray(categoryIds)) return res.status(400).json({ error: 'categoryIds must be an array' })

    await prisma.promotionCategory.deleteMany({ where: { promotionId: req.params.id } })
    if (categoryIds.length > 0) {
      await prisma.promotionCategory.createMany({
        data: categoryIds.map(cid => ({ promotionId: req.params.id, categoryId: cid })),
        skipDuplicates: true,
      })
    }

    const promo = await prisma.promotion.findUnique({
      where: { id: req.params.id },
      include: PROMO_INCLUDE,
    })
    res.json({ ...promo, computedStatus: promotionStatus(promo) })
  } catch (err) { next(err) }
})

router.post('/:id/collections', requirePerm('campaigns', 'write'), async (req, res, next) => {
  try {
    const { collectionIds } = req.body
    if (!Array.isArray(collectionIds)) return res.status(400).json({ error: 'collectionIds must be an array' })

    await prisma.promotionCollection.deleteMany({ where: { promotionId: req.params.id } })
    if (collectionIds.length > 0) {
      await prisma.promotionCollection.createMany({
        data: collectionIds.map(cid => ({ promotionId: req.params.id, collectionId: cid })),
        skipDuplicates: true,
      })
    }

    const promo = await prisma.promotion.findUnique({
      where: { id: req.params.id },
      include: PROMO_INCLUDE,
    })
    res.json({ ...promo, computedStatus: promotionStatus(promo) })
  } catch (err) { next(err) }
})

// ── admin: marketing context ──────────────────────────────────────────────

router.get('/:id/context', requirePerm('campaigns', 'read'), async (req, res, next) => {
  try {
    const context = await suggestCampaignsForPromotion(req.params.id)
    res.json(context)
  } catch (err) { next(err) }
})

// ── admin: list campaigns for linking dropdown ───────────────────────────

router.get('/meta/campaigns', requirePerm('campaigns', 'read'), async (_req, res, next) => {
  try {
    const campaigns = await prisma.homepageCampaign.findMany({
      select: { id: true, name: true, startsAt: true, endsAt: true, isActive: true },
      orderBy: [{ priority: 'desc' }, { startsAt: 'desc' }],
      take: 50,
    })
    res.json(campaigns)
  } catch (err) { next(err) }
})

export default router

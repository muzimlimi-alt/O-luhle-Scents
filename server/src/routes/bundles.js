import { Router } from 'express'
import prisma from '../lib/prisma.js'
import { convertPrice } from '../lib/currencyService.js'
import { requirePerm } from '../middleware/auth.js'

const router = Router()

// GET /api/bundles/:productId — get bundle contents (public)
router.get('/:productId', async (req, res, next) => {
  try {
    const currency = req.query.currency || 'ZAR'
    const product = await prisma.product.findUnique({
      where: { id: req.params.productId },
      select: { id: true, family: true }
    })

    if (!product || product.family !== 'GIFT_SET') {
      return res.json({ items: [] })
    }

    const items = await prisma.bundleItem.findMany({
      where: { bundleId: req.params.productId },
      orderBy: { sortOrder: 'asc' },
      include: {
        product: {
          select: {
            id: true,
            name: true,
            primaryImage: true,
            family: true,
            brand: true,
            type: true
          }
        },
        variant: {
          select: {
            id: true,
            size: true,
            volume: true,
            uom: true,
            price: true
          }
        }
      }
    })

    const result = await Promise.all(items.map(async (item) => ({
      id: item.id,
      quantity: item.quantity,
      product: item.product,
      variant: item.variant ? {
        ...item.variant,
        price: await convertPrice(item.variant.price, currency),
        currency
      } : null
    })))

    res.json({ items: result })
  } catch (err) {
    next(err)
  }
})

// POST /api/bundles/:productId — set bundle contents (admin)
router.post('/:productId', requirePerm('products', 'write'), async (req, res, next) => {
  try {
    const { items } = req.body
    if (!Array.isArray(items)) {
      return res.status(400).json({ error: 'items array is required' })
    }

    // Clear existing items
    await prisma.bundleItem.deleteMany({ where: { bundleId: req.params.productId } })

    // Create new items
    const created = await Promise.all(items.map((item, idx) =>
      prisma.bundleItem.create({
        data: {
          bundleId: req.params.productId,
          productId: item.productId,
          variantId: item.variantId || null,
          quantity: item.quantity || 1,
          sortOrder: idx
        }
      })
    ))

    res.json({ items: created })
  } catch (err) {
    next(err)
  }
})

export default router

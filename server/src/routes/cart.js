import { Router } from 'express'
import prisma from '../lib/prisma.js'
import { convertPrice } from '../lib/currencyService.js'
import { cartLimiter } from '../middleware/rateLimit.js'
import { resolveProductPromotion } from '../lib/promotionEngine.js'
import { isGiftSet, loadContents, giftSetProblem, buildableSets } from '../lib/giftSets.js'

const router = Router()

// POST /api/cart/validate
// Expects { items: [{ variantId: string, quantity: number }], currency: string }
router.post('/validate', cartLimiter, async (req, res, next) => {
  try {
    const { items = [], currency = 'ZAR' } = req.body

    if (!Array.isArray(items)) {
      return res.status(400).json({ error: 'Items must be an array' })
    }

    const validationResults = await Promise.all(items.map(async (item) => {
      const variant = await prisma.productVariant.findUnique({
        where: { id: item.variantId },
        include: { 
          product: true,
          inventory: true 
        }
      })

      if (!variant || variant.product.status !== 'ACTIVE') {
        return {
          variantId: item.variantId,
          valid: false,
          reason: 'Product no longer available'
        }
      }

      const requestQty = item.quantity || item.qty || 0
      let availableStock = variant.inventory?.quantity || 0
      let isStockSufficient = availableStock >= requestQty
      let reason
      // Gift sets: stock comes from their contents; schedule and status apply.
      if (isGiftSet(variant.product)) {
        const contents = (await loadContents([variant.productId])).get(variant.productId)
        availableStock = buildableSets(contents)
        reason = giftSetProblem(variant.product, contents, requestQty) || undefined
        isStockSufficient = !reason
      }
      const currentPrice = await convertPrice(variant.price, currency)

      // Resolve active promotion for this variant
      let promoInfo = null
      try {
        const promo = await resolveProductPromotion(item.variantId)
        if (promo) {
          promoInfo = {
            effectivePrice: await convertPrice(promo.effectivePrice, currency),
            originalPrice: await convertPrice(promo.originalPrice, currency),
            discount: promo.discount,
            promotionName: promo.promotion.name,
            promotionLabel: promo.promotion.publicLabel,
            discountType: promo.promotion.discountType,
            discountValue: promo.promotion.discountValue,
            endsAt: promo.promotion.endsAt,
          }
        }
      } catch (_) { /* promotions table may not exist yet */ }

      return {
        variantId: item.variantId,
        productId: variant.productId,
        name: variant.product.name,
        size: variant.size,
        price: currentPrice,
        currency,
        stockStatus: isStockSufficient ? 'available' : 'insufficient',
        availableQuantity: availableStock,
        valid: isStockSufficient,
        reason,
        promotion: promoInfo,
      }
    }))

    const hasChanges = validationResults.some(r => !r.valid)
    
    res.json({
      valid: !hasChanges,
      results: validationResults
    })
  } catch (err) {
    next(err)
  }
})

export default router

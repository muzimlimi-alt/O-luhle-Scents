import prisma from './prisma.js'

// Half-open interval: start <= now < end
function isPromotionLive(promo, now = new Date()) {
  if (promo.status !== 'ACTIVE' && promo.status !== 'SCHEDULED') return false
  const start = new Date(promo.startsAt)
  if (now < start) return false
  if (promo.endsAt && now >= new Date(promo.endsAt)) return false
  if (promo.usageLimit != null && promo.usedCount >= promo.usageLimit) return false
  return true
}

// Fetch all promotions that could apply right now
async function getActivePromotions() {
  const now = new Date()
  const promos = await prisma.promotion.findMany({
    where: {
      status: { in: ['ACTIVE', 'SCHEDULED'] },
      startsAt: { lte: now },
      OR: [
        { endsAt: null },
        { endsAt: { gt: now } },
      ],
    },
    include: {
      products: true,
      categories: true,
      collections: true,
    },
    orderBy: { priority: 'desc' },
  })
  return promos.filter(p => isPromotionLive(p, now))
}

// Check if a promotion applies to a specific product.
//
// Rules:
// - CART promotions are cart-level only (resolveCartPromotions). They used to
//   also match every line here, which discounted each item and then the
//   cart total again.
// - Gift sets are already bundle-priced, so they only take a promotion that
//   names them (product, category or collection target). Storewide CART
//   promotions and untargeted codes skip them, and gift set lines don't
//   count toward a CART promotion's subtotal or minimum spend.
// - One promotion per line (best wins); nothing stacks on a line.
function promotionAppliesToProduct(promo, productId, categoryId, collectionIds, family) {
  const giftSet = family === 'GIFT_SET'
  switch (promo.promotionType) {
    case 'PRODUCT':
      return promo.products.some(pp => pp.productId === productId)
    case 'CATEGORY':
      return categoryId && promo.categories.some(pc => pc.categoryId === categoryId)
    case 'COLLECTION':
      return collectionIds?.length > 0 &&
        promo.collections.some(pc => collectionIds.includes(pc.collectionId))
    case 'CART':
      return false
    case 'CODE':
      return promo.products.length === 0 && promo.categories.length === 0 && promo.collections.length === 0
        ? !giftSet
        : promo.products.some(pp => pp.productId === productId) ||
          (categoryId && promo.categories.some(pc => pc.categoryId === categoryId)) ||
          (collectionIds?.length > 0 && promo.collections.some(pc => collectionIds.includes(pc.collectionId)))
    default:
      return false
  }
}

// Calculate discount amount for a given price
function calculateDiscount(promo, price) {
  const p = Number(price)
  let discount = 0
  if (promo.discountType === 'PERCENTAGE') {
    discount = p * Number(promo.discountValue) / 100
  } else if (promo.discountType === 'FIXED_AMOUNT') {
    discount = Number(promo.discountValue)
  }
  if (promo.maxDiscount != null) {
    discount = Math.min(discount, Number(promo.maxDiscount))
  }
  discount = Math.min(discount, p)
  return Math.round(discount * 100) / 100
}

// Resolve the best applicable promotion for a single product variant.
// Returns { promotion, discount, effectivePrice, originalPrice } or null.
async function resolveProductPromotion(variantId, { promotions: cachedPromos, appliedCode } = {}) {
  const variant = await prisma.productVariant.findUnique({
    where: { id: variantId },
    include: {
      product: {
        include: {
          collections: { select: { collectionId: true } },
        },
      },
    },
  })
  if (!variant) return null

  const originalPrice = Number(variant.price)
  const productId = variant.productId
  const categoryId = variant.product.categoryId
  const collectionIds = variant.product.collections.map(c => c.collectionId)

  const promos = cachedPromos || await getActivePromotions()

  // Filter to promotions that target this product (excluding CODE type unless code matches)
  const applicable = promos.filter(p => {
    if (p.promotionType === 'CODE') {
      if (!appliedCode || p.code?.toUpperCase() !== appliedCode.toUpperCase()) return false
    }
    return promotionAppliesToProduct(p, productId, categoryId, collectionIds, variant.product.family)
  })

  if (applicable.length === 0) return null

  // Pick the best (highest priority, then largest discount)
  let best = null
  let bestDiscount = 0
  for (const promo of applicable) {
    const d = calculateDiscount(promo, originalPrice)
    if (d > bestDiscount || (d === bestDiscount && (!best || promo.priority > best.priority))) {
      best = promo
      bestDiscount = d
    }
  }

  if (!best || bestDiscount <= 0) return null

  return {
    promotion: {
      id: best.id,
      name: best.name,
      slug: best.slug,
      publicLabel: best.publicLabel,
      promotionType: best.promotionType,
      discountType: best.discountType,
      discountValue: Number(best.discountValue),
      code: best.code,
      endsAt: best.endsAt,
    },
    discount: bestDiscount,
    effectivePrice: Math.round((originalPrice - bestDiscount) * 100) / 100,
    originalPrice,
  }
}

// Resolve promotions for a full cart.
// items: [{ variantId, quantity }]
// Returns { items: [...enriched], subtotal, totalDiscount, promotionsApplied }
async function resolveCartPromotions(items, { appliedCode, customerId } = {}) {
  if (!items?.length) return { items: [], subtotal: 0, totalDiscount: 0, promotionsApplied: [] }

  const promos = await getActivePromotions()
  const promotionsUsed = new Map()
  const enrichedItems = []
  let subtotal = 0
  let totalDiscount = 0
  let giftSetTotal = 0 // excluded from CART promotions

  for (const item of items) {
    const result = await resolveProductPromotion(item.variantId, {
      promotions: promos,
      appliedCode,
    })

    const variant = await prisma.productVariant.findUnique({
      where: { id: item.variantId },
      include: { product: true },
    })
    if (!variant) continue

    const originalPrice = Number(variant.price)
    const qty = item.quantity || 1
    const lineStart = subtotal

    if (result) {
      const promo = result.promotion
      // Check per-customer limit
      if (promo.id && customerId) {
        const fullPromo = promos.find(p => p.id === promo.id)
        if (fullPromo?.perCustomerLimit != null) {
          const usageCount = await prisma.promotionUsage.count({
            where: { promotionId: promo.id, customerId },
          })
          if (usageCount >= fullPromo.perCustomerLimit) {
            enrichedItems.push({
              variantId: item.variantId,
              quantity: qty,
              originalPrice,
              effectivePrice: originalPrice,
              discount: 0,
              lineTotal: originalPrice * qty,
              promotion: null,
            })
            subtotal += originalPrice * qty
            if (variant.product.family === 'GIFT_SET') giftSetTotal += originalPrice * qty
            continue
          }
        }
      }

      const lineDiscount = result.discount * qty
      const lineTotal = result.effectivePrice * qty
      enrichedItems.push({
        variantId: item.variantId,
        quantity: qty,
        originalPrice,
        effectivePrice: result.effectivePrice,
        discount: result.discount,
        lineTotal,
        promotion: result.promotion,
      })
      subtotal += lineTotal
      totalDiscount += lineDiscount
      promotionsUsed.set(promo.id, promo)
    } else {
      enrichedItems.push({
        variantId: item.variantId,
        quantity: qty,
        originalPrice,
        effectivePrice: originalPrice,
        discount: 0,
        lineTotal: originalPrice * qty,
        promotion: null,
      })
      subtotal += originalPrice * qty
    }
    if (variant.product.family === 'GIFT_SET') giftSetTotal += subtotal - lineStart
  }

  // Check cart-wide promotions (min spend) — on the non-gift-set subtotal
  let cartPromos = promos.filter(p =>
    p.promotionType === 'CART' &&
    (!p.code || (appliedCode && p.code.toUpperCase() === appliedCode.toUpperCase()))
  )
  // Stacking: unless every cart promotion allows stacking, only the one
  // giving the biggest discount applies.
  const cartBase = subtotal - giftSetTotal
  cartPromos = cartPromos.filter(p => p.minSpend == null || cartBase >= Number(p.minSpend))
  if (cartPromos.some(p => p.stackPolicy === 'NONE') && cartPromos.length > 1) {
    const base = cartBase
    cartPromos = [cartPromos.reduce((best, p) => (
      calculateDiscount(p, base) > calculateDiscount(best, base) ? p : best
    ))]
  }
  for (const promo of cartPromos) {
    const eligible = subtotal - giftSetTotal
    if (eligible <= 0) continue
    if (promo.minSpend != null && eligible < Number(promo.minSpend)) continue
    const cartDiscount = calculateDiscount(promo, eligible)
    if (cartDiscount > 0) {
      totalDiscount += cartDiscount
      subtotal -= cartDiscount
      promotionsUsed.set(promo.id, {
        id: promo.id,
        name: promo.name,
        slug: promo.slug,
        publicLabel: promo.publicLabel,
        promotionType: promo.promotionType,
        discountType: promo.discountType,
        discountValue: Number(promo.discountValue),
        code: promo.code,
        endsAt: promo.endsAt,
        cartDiscount,
      })
    }
  }

  return {
    items: enrichedItems,
    subtotal: Math.round(subtotal * 100) / 100,
    totalDiscount: Math.round(totalDiscount * 100) / 100,
    promotionsApplied: Array.from(promotionsUsed.values()),
  }
}

// Validate a promo code (for checkout code entry)
async function validatePromoCode(code, subtotal, customerId) {
  if (!code) return { valid: false, error: 'No code provided' }

  const promo = await prisma.promotion.findUnique({
    where: { code: code.toUpperCase() },
    include: { products: true, categories: true, collections: true },
  })

  if (!promo) return { valid: false, error: 'Invalid promotion code' }
  if (!isPromotionLive(promo)) return { valid: false, error: 'This promotion has expired' }
  if (promo.promotionType !== 'CODE') return { valid: false, error: 'Invalid promotion code' }

  if (promo.minSpend != null && subtotal < Number(promo.minSpend)) {
    return { valid: false, error: `Minimum spend of R${Number(promo.minSpend).toFixed(2)} required` }
  }

  if (promo.perCustomerLimit != null && customerId) {
    const usageCount = await prisma.promotionUsage.count({
      where: { promotionId: promo.id, customerId },
    })
    if (usageCount >= promo.perCustomerLimit) {
      return { valid: false, error: 'You have already used this promotion' }
    }
  }

  return {
    valid: true,
    promotion: {
      id: promo.id,
      name: promo.name,
      publicLabel: promo.publicLabel,
      discountType: promo.discountType,
      discountValue: Number(promo.discountValue),
      maxDiscount: promo.maxDiscount ? Number(promo.maxDiscount) : null,
    },
  }
}

// Record that a promotion was used (call inside the order transaction)
async function recordPromotionUsage(tx, promotionId, orderId, customerId) {
  await tx.promotionUsage.create({
    data: { promotionId, orderId, customerId },
  })
  await tx.promotion.update({
    where: { id: promotionId },
    data: { usedCount: { increment: 1 } },
  })
}

// Get all products that have an active promotion (for the Sale page)
async function getSaleProducts({ page = 1, limit = 24, categoryId, sort = 'discount' } = {}) {
  const promos = await getActivePromotions()
  const autoPromos = promos.filter(p => p.promotionType !== 'CODE')
  if (autoPromos.length === 0) return { products: [], total: 0, page, limit }

  // Build product ID filters from promotions
  const targetProductIds = new Set()
  const targetCategoryIds = new Set()
  const targetCollectionIds = new Set()

  for (const p of autoPromos) {
    if (p.promotionType === 'PRODUCT') {
      p.products.forEach(pp => targetProductIds.add(pp.productId))
    } else if (p.promotionType === 'CATEGORY') {
      p.categories.forEach(pc => targetCategoryIds.add(pc.categoryId))
    } else if (p.promotionType === 'COLLECTION') {
      p.collections.forEach(pc => targetCollectionIds.add(pc.collectionId))
    }
  }

  // Build where clause
  const orConditions = []
  if (targetProductIds.size > 0) {
    orConditions.push({ id: { in: Array.from(targetProductIds) } })
  }
  if (targetCategoryIds.size > 0) {
    orConditions.push({ categoryId: { in: Array.from(targetCategoryIds) } })
  }
  if (targetCollectionIds.size > 0) {
    orConditions.push({ collections: { some: { collectionId: { in: Array.from(targetCollectionIds) } } } })
  }

  if (orConditions.length === 0 && !autoPromos.some(p => p.promotionType === 'CART')) {
    return { products: [], total: 0, page, limit }
  }

  const where = {
    status: 'ACTIVE',
    variants: { some: {} },
    ...(orConditions.length > 0 ? { OR: orConditions } : {}),
    ...(categoryId ? { categoryId } : {}),
  }

  const [products, total] = await Promise.all([
    prisma.product.findMany({
      where,
      include: {
        variants: { include: { inventory: true } },
        collections: { select: { collectionId: true } },
      },
      take: limit,
      skip: (page - 1) * limit,
    }),
    prisma.product.count({ where }),
  ])

  // Enrich each product with its best promotion
  const enriched = products.map(product => {
    const lowestVariant = product.variants.reduce(
      (min, v) => (Number(v.price) < Number(min.price) ? v : min),
      product.variants[0]
    )
    const originalPrice = Number(lowestVariant.price)
    const collectionIds = product.collections.map(c => c.collectionId)

    let bestDiscount = 0
    let bestPromo = null
    for (const promo of autoPromos) {
      if (!promotionAppliesToProduct(promo, product.id, product.categoryId, collectionIds, product.family)) continue
      const d = calculateDiscount(promo, originalPrice)
      if (d > bestDiscount) {
        bestDiscount = d
        bestPromo = promo
      }
    }

    return {
      ...product,
      originalPrice,
      effectivePrice: Math.round((originalPrice - bestDiscount) * 100) / 100,
      discount: bestDiscount,
      discountPercent: bestDiscount > 0
        ? Math.round((bestDiscount / originalPrice) * 100)
        : 0,
      promotion: bestPromo ? {
        id: bestPromo.id,
        name: bestPromo.name,
        publicLabel: bestPromo.publicLabel,
        endsAt: bestPromo.endsAt,
      } : null,
    }
  }).filter(p => p.discount > 0)

  // Sort
  if (sort === 'discount') {
    enriched.sort((a, b) => b.discountPercent - a.discountPercent)
  } else if (sort === 'price_asc') {
    enriched.sort((a, b) => a.effectivePrice - b.effectivePrice)
  } else if (sort === 'price_desc') {
    enriched.sort((a, b) => b.effectivePrice - a.effectivePrice)
  }

  return { products: enriched, total: enriched.length, page, limit }
}

export {
  isPromotionLive,
  getActivePromotions,
  promotionAppliesToProduct,
  calculateDiscount,
  resolveProductPromotion,
  resolveCartPromotions,
  validatePromoCode,
  recordPromotionUsage,
  getSaleProducts,
}

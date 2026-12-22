// Catalogue reads for server-rendered SEO. The database and promotion
// engine stay authoritative: prices, stock and sale prices come from the
// same code paths the storefront and checkout use, never from client state.

import prisma from '../lib/prisma.js'
import { getActivePromotions, resolveProductPromotion } from '../lib/promotionEngine.js'
import { absoluteUrl } from './config.js'
import { applyDerivedStock, isGiftSet, scheduleState } from '../lib/giftSets.js'

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const productPath = (id) => `/product-detail.html?id=${encodeURIComponent(id)}`
export const categoryPath = (slug) => `/shop.html?cat=${encodeURIComponent(slug)}`
export const collectionPath = (slug) => `/shop.html?collection=${encodeURIComponent(slug)}`

export function productImageUrls(p) {
  const files = []
  if (p.primaryImage) files.push(p.primaryImage)
  try {
    const extra = JSON.parse(p.images || '[]')
    if (Array.isArray(extra)) for (const f of extra) if (typeof f === 'string' && f) files.push(f)
  } catch { /* malformed legacy value — primary image still used */ }
  return [...new Set(files)].map((f) => absoluteUrl(`/images/products/${encodeURIComponent(f)}`))
}

export async function loadProductForSeo(id) {
  if (!UUID_RE.test(id || '')) return null
  const product = await prisma.product.findUnique({
    where: { id },
    include: {
      category: { select: { name: true, slug: true, isActive: true } },
      brandRef: { select: { name: true } },
      variants: { include: { inventory: true }, orderBy: { price: 'asc' } },
    },
  })
  // Gift sets: stock comes from their contents; outside the sale window
  // they're treated as not public (same as the storefront API).
  if (product && isGiftSet(product)) {
    if (scheduleState(product) !== 'live') product.status = 'DRAFT'
    await applyDerivedStock([product])
  }
  return product
}

// Same availability rule as checkout's reservation system: units on hand
// minus units held for in-flight checkouts.
export const sellableUnits = (inv) => Math.max(0, (inv?.quantity || 0) - (inv?.reserved || 0))

// One offer per variant with its authoritative price. A sale price is
// published only for promotions that apply without a code and without
// basket conditions (min spend / min quantity) — anything else is not a
// price every shopper actually gets, so the regular price stands.
export async function buildOffers(product) {
  const promotions = await getActivePromotions()
  const unconditional = new Map(
    promotions
      .filter((p) => p.promotionType !== 'CODE' && p.minSpend == null && p.minQuantity == null)
      .map((p) => [p.id, p]),
  )
  const offers = []
  for (const v of product.variants || []) {
    const regular = Number(v.price)
    if (!Number.isFinite(regular) || regular <= 0) continue
    let sale = null
    const resolved = await resolveProductPromotion(v.id, { promotions })
    if (resolved && resolved.effectivePrice < regular && unconditional.has(resolved.promotion.id)) {
      sale = { originalPrice: regular, endsAt: resolved.promotion.endsAt || null }
    }
    offers.push({
      sku: v.sku,
      size: v.size,
      price: sale ? resolved.effectivePrice : regular,
      sale,
      inStock: sellableUnits(v.inventory) > 0,
    })
  }
  return offers
}

export async function findActiveCategory(slug) {
  if (!slug) return null
  return prisma.category.findFirst({ where: { slug: { equals: slug, mode: 'insensitive' }, isActive: true } })
}

export async function findActiveCollection(slug) {
  if (!slug) return null
  return prisma.collection.findFirst({ where: { slug: { equals: slug, mode: 'insensitive' }, isActive: true } })
}

// Products listed on a category/collection landing page, in shop order.
export async function listingProducts(where) {
  const rows = await prisma.product.findMany({
    where: { status: 'ACTIVE', ...where },
    select: { id: true, name: true },
    orderBy: [{ isFeatured: 'desc' }, { featuredOrder: 'asc' }, { createdAt: 'desc' }],
    take: 100,
  })
  return rows.map((r) => ({ name: r.name, url: absoluteUrl(productPath(r.id)) }))
}

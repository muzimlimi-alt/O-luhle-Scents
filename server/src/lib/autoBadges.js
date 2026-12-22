import prisma from './prisma.js'
import { newArrivalWhere } from './merchandising.js'

const BADGE_CACHE_TTL = 5 * 60 * 1000
let badgeCache = null
let badgeCacheTime = 0

async function computeAutoBadges() {
  const now = Date.now()
  if (badgeCache && now - badgeCacheTime < BADGE_CACHE_TTL) return badgeCache

  const ninetyDaysAgo = new Date(now - 90 * 24 * 60 * 60 * 1000)

  // Sales per product WITH its family, so we can rank within each category
  const salesData = await prisma.$queryRaw`
    SELECT pv.product_id AS "productId", p.family, COALESCE(SUM(oi.quantity), 0)::int AS "totalSold"
    FROM order_items oi
    JOIN product_variants pv ON pv.id = oi.variant_id
    JOIN orders o ON o.id = oi.order_id
    JOIN products p ON p.id = pv.product_id
    WHERE o.status NOT IN ('cancelled', 'refunded')
      AND o.created_at >= ${ninetyDaysAgo}
    GROUP BY pv.product_id, p.family
    ORDER BY "totalSold" DESC
  `

  // Wishlist saves per product with family
  const wishlistData = await prisma.$queryRaw`
    SELECT wi.product_id AS "productId", p.family, COUNT(*)::int AS "saves"
    FROM wishlist_items wi
    JOIN products p ON p.id = wi.product_id
    GROUP BY wi.product_id, p.family
    ORDER BY "saves" DESC
  `

  // New products — same rule as the homepage New Arrivals section
  const newProducts = await prisma.product.findMany({
    where: { status: 'ACTIVE', ...newArrivalWhere(new Date(now)) },
    select: { id: true },
  })

  const newSet = new Set(newProducts.map(p => p.id))

  // Group sales by family to compute per-category thresholds
  const salesByFamily = new Map()
  for (const r of salesData) {
    const fam = r.family || 'PERFUME'
    if (!salesByFamily.has(fam)) salesByFamily.set(fam, [])
    salesByFamily.get(fam).push(r)
  }

  const badges = new Map()

  for (const [family, familySales] of salesByFamily) {
    const sorted = familySales.filter(r => r.totalSold > 0).sort((a, b) => b.totalSold - a.totalSold)

    const topThreshold = sorted.length >= 3
      ? sorted[Math.max(0, Math.floor(sorted.length * 0.15) - 1)].totalSold
      : 5
    const popularThreshold = sorted.length >= 5
      ? sorted[Math.max(0, Math.floor(sorted.length * 0.4) - 1)].totalSold
      : 2

    for (const r of sorted) {
      if (r.totalSold >= topThreshold) {
        badges.set(r.productId, 'BESTSELLER')
      } else if (r.totalSold >= popularThreshold) {
        badges.set(r.productId, 'POPULAR')
      }
    }
  }

  // Wishlist-based POPULAR — also per family
  const wishByFamily = new Map()
  for (const r of wishlistData) {
    const fam = r.family || 'PERFUME'
    if (!wishByFamily.has(fam)) wishByFamily.set(fam, [])
    wishByFamily.get(fam).push(r)
  }
  for (const [family, familyWish] of wishByFamily) {
    const minSaves = Math.max(2, Math.ceil(familyWish.length * 0.3))
    for (const r of familyWish) {
      if (!badges.has(r.productId) && r.saves >= minSaves) {
        badges.set(r.productId, 'POPULAR')
      }
    }
  }

  // New: launched in the last 30 days (overrides popular, not bestseller)
  for (const id of newSet) {
    if (!badges.has(id) || badges.get(id) === 'POPULAR') {
      badges.set(id, 'NEW')
    }
  }

  badgeCache = badges
  badgeCacheTime = now
  return badges
}

function invalidateBadgeCache() {
  badgeCache = null
  badgeCacheTime = 0
}

async function getProductBadge(productId, manualBadge) {
  if (manualBadge) return manualBadge
  const badges = await computeAutoBadges()
  return badges.get(productId) || null
}

async function enrichProductsWithBadges(products) {
  const badges = await computeAutoBadges()
  for (const p of products) {
    if (!p.cardBadge) {
      const auto = badges.get(p.id)
      if (auto) p.cardBadge = auto
    }
  }
  return products
}

export {
  computeAutoBadges,
  invalidateBadgeCache,
  getProductBadge,
  enrichProductsWithBadges,
}

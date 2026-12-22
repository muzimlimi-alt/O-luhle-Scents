import prisma from './prisma.js'
import { newArrivalWhere, SALES_STATUSES, salesSince } from './merchandising.js'

const BADGE_CACHE_TTL = 5 * 60 * 1000
let badgeCache = null
let badgeCacheTime = 0

async function computeAutoBadges() {
  const now = Date.now()
  if (badgeCache && now - badgeCacheTime < BADGE_CACHE_TTL) return badgeCache

  const since = salesSince(new Date(now))

  // Sales per product WITH its family, so we can rank within each category.
  // Same sales rule as the sales-ranked sorts (see lib/merchandising.js).
  const salesData = await prisma.$queryRaw`
    SELECT pv.product_id AS "productId", p.family, COALESCE(SUM(oi.quantity), 0)::int AS "totalSold"
    FROM order_items oi
    JOIN product_variants pv ON pv.id = oi.variant_id
    JOIN orders o ON o.id = oi.order_id
    JOIN products p ON p.id = pv.product_id
    WHERE o.status = ANY(${SALES_STATUSES})
      AND o.created_at >= ${since}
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

// ── Shop badge filter ────────────────────────────────────────────────────────
// A card shows the manual badge when one is set ('' means Auto), otherwise the
// automatic one. The filter follows the card, so "Bestseller", "BESTSELLER"
// and the automatic badge are one option: case, spacing and punctuation
// don't count.
const badgeKey = (text) => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '')

// The admin's badge presets, in filter order; custom badges follow, A–Z.
// SALE is left out: the shop's "On Sale" filter follows real promotion prices.
const BADGE_FILTER_LABELS = new Map([
  ['new', 'New'],
  ['bestseller', 'Bestseller'],
  ['popular', 'Popular'],
  ['limited', 'Limited'],
  ['exclusive', 'Exclusive'],
  ['back-in-stock', 'Back in Stock'],
])
const BADGE_FILTER_ORDER = [...BADGE_FILTER_LABELS.keys()]
const titleCase = (text) => String(text).trim().toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase())

// Filter options for these products ({ id, cardBadge }): each badge their
// cards show, once, with how many cards show it.
async function badgeFacets(products) {
  const auto = await computeAutoBadges()
  const byKey = new Map()
  for (const p of products) {
    const text = p.cardBadge || auto.get(p.id)
    const key = badgeKey(text)
    if (!key || key === 'sale') continue
    if (!byKey.has(key)) byKey.set(key, { slug: key, name: BADGE_FILTER_LABELS.get(key) || titleCase(text), count: 0 })
    byKey.get(key).count++
  }
  const rank = (slug) => (BADGE_FILTER_LABELS.has(slug) ? BADGE_FILTER_ORDER.indexOf(slug) : BADGE_FILTER_ORDER.length)
  return [...byKey.values()].sort((a, b) => rank(a.slug) - rank(b.slug) || a.name.localeCompare(b.name))
}

// Ids of the products whose card shows any of these badges.
async function productIdsWithBadge(badges) {
  const wanted = new Set(badges.map(badgeKey).filter(Boolean))
  if (!wanted.size) return []
  const [auto, manual] = await Promise.all([
    computeAutoBadges(),
    prisma.product.findMany({ where: { cardBadge: { not: null } }, select: { id: true, cardBadge: true } }),
  ])
  const ids = new Set()
  const hasManual = new Set()
  for (const p of manual) {
    if (!p.cardBadge) continue
    hasManual.add(p.id)
    if (wanted.has(badgeKey(p.cardBadge))) ids.add(p.id)
  }
  for (const [id, badge] of auto) {
    if (!hasManual.has(id) && wanted.has(badgeKey(badge))) ids.add(id)
  }
  return [...ids]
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
  badgeFacets,
  productIdsWithBadge,
}

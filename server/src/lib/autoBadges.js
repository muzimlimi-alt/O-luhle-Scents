import prisma from './prisma.js'
import { newArrivalWhere, SALES_STATUSES, salesSince } from './merchandising.js'
import { getBadgeRules } from './merchRules.js'

const BADGE_CACHE_TTL = 5 * 60 * 1000
let badgeCache = null
let badgeCacheTime = 0

const FAMILY_LABELS = {
  PERFUME: 'perfumes',
  CANDLE: 'candles',
  BATH_SALT: 'bath salts',
  GIFT_SET: 'gift sets',
  HOME_FRAGRANCE: 'home fragrances',
  ACCESSORY: 'accessories',
}

// What the automatic badges are worked out from, over the rules' windows:
// paid-for units and revenue per product in the sales window (the same sales
// rule as the sales-ranked sorts, see lib/merchandising.js), wishlist saves,
// and which products count as new (the homepage New Arrivals rule).
async function loadBadgeSignals(now, rules) {
  const since = salesSince(new Date(now), rules.salesWindowDays)
  const [salesData, wishlistData, newProducts] = await Promise.all([
    prisma.$queryRaw`
      SELECT pv.product_id AS "productId", p.family,
             COALESCE(SUM(oi.quantity), 0)::int AS "totalSold",
             COALESCE(SUM(oi.quantity * oi.price_at_purchase), 0)::float AS "revenue"
      FROM order_items oi
      JOIN product_variants pv ON pv.id = oi.variant_id
      JOIN orders o ON o.id = oi.order_id
      JOIN products p ON p.id = pv.product_id
      WHERE o.status = ANY(${SALES_STATUSES})
        AND o.created_at >= ${since}
      GROUP BY pv.product_id, p.family
      ORDER BY "totalSold" DESC
    `,
    prisma.$queryRaw`
      SELECT wi.product_id AS "productId", p.family, COUNT(*)::int AS "saves"
      FROM wishlist_items wi
      JOIN products p ON p.id = wi.product_id
      GROUP BY wi.product_id, p.family
      ORDER BY "saves" DESC
    `,
    prisma.product.findMany({
      where: { status: 'ACTIVE', ...newArrivalWhere(new Date(now), rules.newDays) },
      select: { id: true },
    }),
  ])
  return { since, salesData, wishlistData, newIds: new Set(newProducts.map((p) => p.id)) }
}

// The badge rules (lib/merchRules.js) applied to those signals.
//
// Within each product family, the products that sold anything are ranked by
// units. Bestseller: the top bestsellerTopPercent of that ranking (always at
// least the top product, ties included) that also sold bestsellerMinUnits or
// more. Popular: the rest of the top popularTopPercent with popularMinUnits
// or more, or any product saved to popularMinSaves wishlists. New: launched
// within newDays; it replaces Popular but never Bestseller.
//
// Returns { badges: Map id → { badge, reason }, ranks: Map id → { rank, of } }.
function applyBadgeRules({ salesData, wishlistData, newIds }, rules) {
  const badges = new Map()
  const ranks = new Map()

  const byFamily = new Map()
  for (const r of salesData) {
    if (!(r.totalSold > 0)) continue
    const family = r.family || 'PERFUME'
    if (!byFamily.has(family)) byFamily.set(family, [])
    byFamily.get(family).push(r)
  }

  for (const [family, rows] of byFamily) {
    rows.sort((a, b) => b.totalSold - a.totalSold)
    const n = rows.length
    const cutoff = (percent) => rows[Math.min(n, Math.max(1, Math.ceil((n * percent) / 100))) - 1].totalSold
    const bestsellerCut = cutoff(rules.bestsellerTopPercent)
    const popularCut = cutoff(rules.popularTopPercent)
    const label = FAMILY_LABELS[family] || 'products'
    let rank = 0
    rows.forEach((r, i) => {
      if (i === 0 || r.totalSold !== rows[i - 1].totalSold) rank = i + 1
      ranks.set(r.productId, { rank, of: n })
      const why = `#${rank} of ${n} ${label} by units sold (${r.totalSold} in ${rules.salesWindowDays} days)`
      if (rules.bestsellerEnabled && r.totalSold >= bestsellerCut && r.totalSold >= rules.bestsellerMinUnits) {
        badges.set(r.productId, { badge: 'BESTSELLER', reason: why })
      } else if (rules.popularEnabled && r.totalSold >= popularCut && r.totalSold >= rules.popularMinUnits) {
        badges.set(r.productId, { badge: 'POPULAR', reason: why })
      }
    })
  }

  if (rules.popularEnabled && rules.popularMinSaves > 0) {
    for (const r of wishlistData) {
      if (!badges.has(r.productId) && r.saves >= rules.popularMinSaves) {
        badges.set(r.productId, { badge: 'POPULAR', reason: `Saved to ${r.saves} wishlists` })
      }
    }
  }

  if (rules.newEnabled) {
    for (const id of newIds) {
      const current = badges.get(id)
      if (!current || current.badge === 'POPULAR') {
        badges.set(id, { badge: 'NEW', reason: `Launched in the last ${rules.newDays} days` })
      }
    }
  }

  return { badges, ranks }
}

async function computeAutoBadges() {
  const now = Date.now()
  if (badgeCache && now - badgeCacheTime < BADGE_CACHE_TTL) return badgeCache

  const rules = await getBadgeRules()
  const { badges } = applyBadgeRules(await loadBadgeSignals(now, rules), rules)

  badgeCache = new Map([...badges].map(([id, b]) => [id, b.badge]))
  badgeCacheTime = now
  return badgeCache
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
  loadBadgeSignals,
  applyBadgeRules,
  invalidateBadgeCache,
  getProductBadge,
  enrichProductsWithBadges,
  badgeFacets,
  productIdsWithBadge,
}

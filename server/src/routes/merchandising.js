import { Router } from 'express'
import prisma from '../lib/prisma.js'
import { requirePerm } from '../middleware/auth.js'
import { applyBadgeRules, invalidateBadgeCache, loadBadgeSignals } from '../lib/autoBadges.js'
import { BADGE_RULE_DEFAULTS, getBadgeRules, saveMerchSetting, validateBadgeRules } from '../lib/merchRules.js'
import { giftWhere } from '../lib/merchandising.js'
import { giftSetWindow, scheduleState } from '../lib/giftSets.js'

/**
 * Admin: Catalog → Bestsellers & Featured. Mounted at /api/admin/merchandising.
 *
 *   GET  /bestsellers           the live leaderboard under the saved rules
 *   POST /bestsellers/preview   the same under draft rules (nothing saved)
 *   PUT  /bestsellers/rules     save the rules
 *   GET  /featured              the pinned products, in order, plus the catalogue
 *   PUT  /featured              replace the pinned list (order = list order)
 *
 * Reads need products:read; changes need products:write, the same keys that
 * already guard a product's own featured flag and badge.
 */

const router = Router()
const handle = (fn) => (req, res, next) => fn(req, res).catch(next)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Storefront numbers the Featured tab explains (js/app.js): the homepage
// grids show HOME_GRID_MAX cards, and "Gifted by TOCA" switches to the
// Favourites row while fewer than GIFTS_MIN gift items are live.
const FEATURED_MAX = 24
const HOME_GRID_MAX = 8
const GIFTS_MIN = 3

// Same comparison as the shop's badge filter (lib/autoBadges.js): case, spacing
// and punctuation don't count, so "Bestseller" and BESTSELLER are one badge.
const badgeKey = (text) => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

const minPrice = (variants = []) => {
  const prices = variants.map((v) => Number(v.price)).filter(Number.isFinite)
  return prices.length ? Math.min(...prices) : null
}

// ── Bestsellers ──────────────────────────────────────────────────────────────

async function leaderboard(rules) {
  const now = Date.now()
  const [signals, products] = await Promise.all([
    loadBadgeSignals(now, rules),
    prisma.product.findMany({
      where: { status: 'ACTIVE' },
      select: {
        id: true, name: true, family: true, primaryImage: true, cardBadge: true, isFeatured: true,
        category: { select: { name: true } },
      },
    }),
  ])
  const { badges, ranks } = applyBadgeRules(signals, rules)
  const sales = new Map(signals.salesData.map((r) => [r.productId, r]))
  const saves = new Map(signals.wishlistData.map((r) => [r.productId, r.saves]))

  const rows = products.map((p) => {
    const auto = badges.get(p.id) || null
    const sold = sales.get(p.id)
    const rank = ranks.get(p.id) || null
    return {
      id: p.id,
      name: p.name,
      family: p.family,
      category: p.category?.name || null,
      primaryImage: p.primaryImage,
      isFeatured: p.isFeatured,
      unitsSold: sold?.totalSold || 0,
      revenue: Math.round((sold?.revenue || 0) * 100) / 100,
      wishlistSaves: saves.get(p.id) || 0,
      isNew: signals.newIds.has(p.id),
      familyRank: rank?.rank ?? null,
      familySellers: rank?.of ?? 0,
      autoBadge: auto?.badge || null,
      autoReason: auto?.reason || null,
      manualBadge: p.cardBadge || null,
      badge: p.cardBadge || auto?.badge || null,
    }
  })
  rows.sort((a, b) => b.unitsSold - a.unitsSold || b.revenue - a.revenue || b.wishlistSaves - a.wishlistSaves || a.name.localeCompare(b.name))

  const count = (fn) => rows.filter(fn).length
  return {
    rules,
    window: { days: rules.salesWindowDays, since: signals.since },
    rows,
    summary: {
      products: rows.length,
      unitsSold: rows.reduce((s, r) => s + r.unitsSold, 0),
      revenue: Math.round(rows.reduce((s, r) => s + r.revenue, 0) * 100) / 100,
      sellers: count((r) => r.unitsSold > 0),
      bestseller: count((r) => r.autoBadge === 'BESTSELLER'),
      popular: count((r) => r.autoBadge === 'POPULAR'),
      new: count((r) => r.autoBadge === 'NEW'),
      manual: count((r) => r.manualBadge),
      hiddenByManual: count((r) => r.manualBadge && r.autoBadge && badgeKey(r.manualBadge) !== badgeKey(r.autoBadge)),
    },
  }
}

router.get('/bestsellers', requirePerm('products', 'read'), handle(async (req, res) => {
  res.json({ ...(await leaderboard(await getBadgeRules())), defaults: BADGE_RULE_DEFAULTS })
}))

router.post('/bestsellers/preview', requirePerm('products', 'read'), handle(async (req, res) => {
  const { rules, errors } = validateBadgeRules(req.body?.rules)
  if (errors.length) return res.status(400).json({ error: errors[0], errors })
  res.json(await leaderboard(rules))
}))

router.put('/bestsellers/rules', requirePerm('products', 'write'), handle(async (req, res) => {
  const { rules, errors } = validateBadgeRules(req.body?.rules)
  if (errors.length) return res.status(400).json({ error: errors[0], errors })
  await saveMerchSetting('badges', rules, req.adminId)
  invalidateBadgeCache()
  res.json({ ...(await leaderboard(rules)), defaults: BADGE_RULE_DEFAULTS })
}))

// ── Featured ─────────────────────────────────────────────────────────────────

async function featuredPayload() {
  const now = new Date()
  const [products, liveGiftItems] = await Promise.all([
    prisma.product.findMany({
      where: { status: { not: 'ARCHIVED' } },
      select: {
        id: true, name: true, family: true, status: true, primaryImage: true,
        isFeatured: true, featuredOrder: true, launchDate: true, retirementDate: true,
        category: { select: { name: true } },
        variants: { select: { price: true } },
      },
      orderBy: { name: 'asc' },
    }),
    prisma.product.count({ where: { status: 'ACTIVE', AND: [giftSetWindow(now), giftWhere()] } }),
  ])
  const summary = (p) => ({
    id: p.id,
    name: p.name,
    family: p.family,
    status: p.status,
    category: p.category?.name || null,
    primaryImage: p.primaryImage,
    minPrice: minPrice(p.variants),
    isFeatured: p.isFeatured,
    // Live = a visitor can see it now (active, and a gift set inside its window).
    live: p.status === 'ACTIVE' && (p.family !== 'GIFT_SET' || scheduleState(p, now) === 'live'),
  })
  const pinned = products
    .filter((p) => p.isFeatured)
    .sort((a, b) => a.featuredOrder - b.featuredOrder || a.name.localeCompare(b.name))
    .map(summary)
  return {
    pinned,
    catalogue: products.map(summary),
    max: FEATURED_MAX,
    homepage: {
      grid: HOME_GRID_MAX,
      giftsMin: GIFTS_MIN,
      liveGiftItems,
      favouritesRowShowing: liveGiftItems < GIFTS_MIN,
    },
  }
}

router.get('/featured', requirePerm('products', 'read'), handle(async (req, res) => {
  res.json(await featuredPayload())
}))

router.put('/featured', requirePerm('products', 'write'), handle(async (req, res) => {
  const raw = req.body?.productIds
  if (!Array.isArray(raw)) return res.status(400).json({ error: 'productIds must be a list.' })
  const productIds = [...new Set(raw.map(String))]
  if (productIds.some((id) => !UUID.test(id))) return res.status(400).json({ error: 'One of the products is not valid.' })
  if (productIds.length > FEATURED_MAX) return res.status(400).json({ error: `Pin up to ${FEATURED_MAX} products.` })

  const found = await prisma.product.count({ where: { id: { in: productIds }, status: { not: 'ARCHIVED' } } })
  if (found !== productIds.length) {
    return res.status(400).json({ error: 'One of the products was archived or deleted. Reload the page and try again.' })
  }

  await prisma.$transaction(async (tx) => {
    await tx.product.updateMany({
      where: { isFeatured: true, id: { notIn: productIds } },
      data: { isFeatured: false, featuredOrder: 0 },
    })
    for (const [index, id] of productIds.entries()) {
      await tx.product.update({ where: { id }, data: { isFeatured: true, featuredOrder: index } })
    }
    await tx.auditLog.create({
      data: { adminUserId: req.adminId || null, action: 'UPDATE_FEATURED_PRODUCTS', entity: 'Product', entityId: null, details: { productIds } },
    })
  })
  res.json(await featuredPayload())
}))

export default router

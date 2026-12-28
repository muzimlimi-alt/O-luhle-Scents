import { Router } from 'express'
import prisma from '../lib/prisma.js'
import { requirePerm } from '../middleware/auth.js'
import { scheduleState } from '../lib/giftSets.js'
import {
  getBadgeRules, getMerchSettings, getPairingRules, getScentFamilies, invalidateMerchSettings,
  PAIRING_RULE_DEFAULTS, saveMerchSetting, splitFamilies, validateFamilies, validatePairingRules, writeMerchSetting,
} from '../lib/merchRules.js'
import {
  loadPairingCandidates, loadPairingLinks, PAIRING_SELECT, productNotes, selectPairings, unitsSold,
} from '../lib/pairings.js'

/**
 * Scent Discovery: fragrance families, product scent profiles, curated
 * pairings and the recommendation rules. Mounted at /api/scent-discovery.
 *
 *   GET    /families                    public: quiz families with live product counts
 *   GET    /admin/families              the full managed list (product editor)
 *   GET    /admin/overview              everything the admin page shows
 *   PUT    /admin/families              save the list (renames carried to products)
 *   PATCH  /admin/products/:id          set one product's scent family
 *   POST   /admin/pairings              pair two products
 *   DELETE /admin/pairings/:id          unpair them
 *   PUT    /admin/pairing-rules         save the recommendation rules
 *   POST   /admin/pairing-preview       what a product page would suggest
 *
 * Admin routes need products:read / products:write, like the per-product
 * pairing editor they sit beside.
 */

const router = Router()
const handle = (fn) => (req, res, next) => fn(req, res).catch(next)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MAX_PAIRINGS_PER_PRODUCT = 12 // same cap as PUT /api/products/:id/pairings

const lower = (s) => String(s || '').toLowerCase()
const visibleNow = (p, now) => p.status === 'ACTIVE' && (p.family !== 'GIFT_SET' || scheduleState(p, now) === 'live')

// family name (lower case) → number of products carrying it
function familyCounts(products) {
  const counts = new Map()
  for (const p of products) {
    for (const f of new Set(splitFamilies(p.scentFamily).map(lower))) counts.set(f, (counts.get(f) || 0) + 1)
  }
  return counts
}

// ── Public ───────────────────────────────────────────────────────────────────

// The Discover quiz's "What mood speaks to you?" step. Every family ticked
// "Show in quiz", in the admin's order, with how many live products carry
// it (the quiz skips families with none, so no answer leads to an empty shop).
router.get('/families', handle(async (req, res) => {
  const now = new Date()
  const [families, products] = await Promise.all([
    getScentFamilies(),
    prisma.product.findMany({
      where: { status: 'ACTIVE', scentFamily: { not: null } },
      select: { status: true, family: true, scentFamily: true, launchDate: true, retirementDate: true },
    }),
  ])
  const counts = familyCounts(products.filter((p) => visibleNow(p, now)))
  res.set('Cache-Control', 'public, max-age=60')
  res.json({
    families: families
      .filter((f) => f.showInQuiz)
      .map((f) => ({ name: f.name, description: f.description, character: f.character, products: counts.get(lower(f.name)) || 0 })),
  })
}))

// ── Admin: families ──────────────────────────────────────────────────────────

router.get('/admin/families', requirePerm('products', 'read'), handle(async (req, res) => {
  res.json({ families: await getScentFamilies() })
}))

router.put('/admin/families', requirePerm('products', 'write'), handle(async (req, res) => {
  const { families, errors } = validateFamilies(req.body?.families)
  if (errors.length) return res.status(400).json({ error: errors[0], errors })

  const current = await getScentFamilies()
  const currentNames = new Set(current.map((f) => lower(f.name)))
  const products = await prisma.product.findMany({
    where: { scentFamily: { not: null } },
    select: { id: true, name: true, scentFamily: true, characteristic: true },
  })

  // A rename is an entry whose originalName was a family when the page loaded.
  const renames = new Map()
  for (const f of families) {
    if (f.originalName && currentNames.has(lower(f.originalName)) && f.originalName !== f.name) {
      renames.set(lower(f.originalName), f.name)
    }
  }
  // Families that were in the list and aren't any more (and weren't renamed).
  const kept = new Set(families.map((f) => lower(f.originalName && currentNames.has(lower(f.originalName)) ? f.originalName : f.name)))
  for (const gone of current.filter((f) => !kept.has(lower(f.name)))) {
    const users = products.filter((p) => splitFamilies(p.scentFamily).some((t) => lower(t) === lower(gone.name)))
    if (users.length) {
      const names = users.slice(0, 3).map((p) => p.name).join(', ') + (users.length > 3 ? ` and ${users.length - 3} more` : '')
      return res.status(409).json({
        error: `${gone.name} is still the scent family of ${users.length} product${users.length === 1 ? '' : 's'} (${names}). Move ${users.length === 1 ? 'it' : 'them'} to another family under Scent profiles first.`,
      })
    }
  }

  // Carry renames to the products that use them. A changed character line
  // reaches only the products still showing the family's old line (or none),
  // so a line written for one product (Luna's "Ethereal, Luminous,
  // Nocturnal") survives edits to its family.
  const currentByName = new Map(current.map((f) => [lower(f.name), f]))
  const lineChange = new Map() // family name (lower case) → { from, to }
  for (const f of families) {
    const was = currentByName.get(lower(f.originalName && currentNames.has(lower(f.originalName)) ? f.originalName : f.name))
    const from = was ? (was.character || '') : ''
    const to = f.character || ''
    if (from !== to) lineChange.set(lower(f.name), { from, to })
  }
  const updates = []
  for (const p of products) {
    const tokens = splitFamilies(p.scentFamily)
    const renamed = tokens.map((t) => renames.get(lower(t)) || t)
    const scentFamily = renamed.some((t, i) => t !== tokens[i]) ? renamed.join(' · ') : p.scentFamily
    const change = lineChange.get(lower(renamed[0]))
    const characteristic = change && (p.characteristic || '') === change.from ? (change.to || null) : p.characteristic
    if (scentFamily !== p.scentFamily || characteristic !== p.characteristic) {
      updates.push({ id: p.id, data: { scentFamily, characteristic } })
    }
  }

  const list = families.map(({ originalName, ...f }) => f)
  await prisma.$transaction(async (tx) => {
    for (const u of updates) await tx.product.update({ where: { id: u.id }, data: u.data })
    await writeMerchSetting(tx, 'families', list, req.adminId)
    if (renames.size) {
      await tx.auditLog.create({
        data: {
          adminUserId: req.adminId || null, action: 'RENAME_SCENT_FAMILIES', entity: 'Product', entityId: null,
          details: { renames: Object.fromEntries(renames), productsUpdated: updates.length },
        },
      })
    }
  })
  invalidateMerchSettings()
  res.json({ families: list, productsUpdated: updates.length })
}))

router.patch('/admin/products/:id', requirePerm('products', 'write'), handle(async (req, res) => {
  const { id } = req.params
  if (!UUID.test(id)) return res.status(404).json({ error: 'Product not found' })
  const families = await getScentFamilies()
  const requested = splitFamilies(req.body?.scentFamily)
  const resolved = requested.map((t) => families.find((f) => lower(f.name) === lower(t)))
  const unknown = requested.find((t, i) => !resolved[i])
  if (unknown) return res.status(400).json({ error: `"${unknown}" isn't a scent family yet. Add it under Fragrance families first.` })

  const product = await prisma.product.findUnique({ where: { id }, select: { id: true, scentFamily: true } })
  if (!product) return res.status(404).json({ error: 'Product not found' })
  const scentFamily = resolved.length ? [...new Set(resolved.map((f) => f.name))].join(' · ') : null
  const characteristic = resolved.length ? (resolved[0].character || null) : null

  await prisma.$transaction([
    prisma.product.update({ where: { id }, data: { scentFamily, characteristic } }),
    prisma.auditLog.create({
      data: {
        adminUserId: req.adminId || null, action: 'UPDATE_PRODUCT_SCENT_FAMILY', entity: 'Product', entityId: id,
        details: { from: product.scentFamily, to: scentFamily },
      },
    }),
  ])
  res.json({ id, scentFamily, characteristic })
}))

// ── Admin: overview ──────────────────────────────────────────────────────────

const parseLoose = (text) => {
  try {
    let value = JSON.parse(text)
    if (typeof value === 'string') value = JSON.parse(value) // the quiz double-encodes
    return value && typeof value === 'object' ? value : null
  } catch {
    return null
  }
}
const asList = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]).map(String)

// Aggregate counts only: what customers ask for, never who asked.
function summariseQuizProfiles(profiles) {
  const tallies = { families: new Map(), categories: new Map(), occasions: new Map(), budgets: new Map() }
  const bump = (map, key) => map.set(key, (map.get(key) || 0) + 1)
  let lastUpdated = null
  for (const row of profiles) {
    const prefs = parseLoose(row.preferences) || {}
    for (const f of asList(prefs.scentFamilies)) bump(tallies.families, f)
    for (const c of asList(prefs.categories)) bump(tallies.categories, c)
    for (const o of asList(prefs.occasion ?? prefs.occasions)) bump(tallies.occasions, o)
    if ('priceRange' in prefs) bump(tallies.budgets, prefs.priceRange || 'any')
    if (!lastUpdated || row.updatedAt > lastUpdated) lastUpdated = row.updatedAt
  }
  const sorted = (map) => [...map].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
  return {
    profiles: profiles.length,
    lastUpdated,
    families: sorted(tallies.families),
    categories: sorted(tallies.categories),
    occasions: sorted(tallies.occasions),
    budgets: sorted(tallies.budgets),
  }
}

router.get('/admin/overview', requirePerm('products', 'read'), handle(async (req, res) => {
  const now = new Date()
  const [settings, badgeRules, products, links, profiles] = await Promise.all([
    getMerchSettings(),
    getBadgeRules(),
    prisma.product.findMany({
      select: {
        ...PAIRING_SELECT, primaryImage: true, characteristic: true, launchDate: true, retirementDate: true,
        category: { select: { name: true } },
      },
      orderBy: { name: 'asc' },
    }),
    loadPairingLinks(),
    prisma.scentProfile.findMany({ select: { preferences: true, updatedAt: true } }),
  ])
  const { scentFamilies: families, pairingRules, familiesCustomised } = settings
  const candidates = products.filter((p) => visibleNow(p, now))
  const sold = pairingRules.autoFill && pairingRules.autoOrder === 'bestselling'
    ? await unitsSold(candidates.map((c) => c.id), badgeRules.salesWindowDays)
    : new Map()

  const listed = products.filter((p) => p.status !== 'ARCHIVED')
  const rows = listed.map((p) => {
    const live = visibleNow(p, now)
    const picks = live ? selectPairings(p, candidates, links, pairingRules, sold) : []
    const reasons = { curated: 0, scentFamily: 0, notes: 0 }
    for (const pick of picks) reasons[pick.reason] += 1
    return {
      id: p.id,
      name: p.name,
      family: p.family,
      category: p.category?.name || null,
      categoryId: p.categoryId,
      status: p.status,
      live,
      primaryImage: p.primaryImage,
      scentFamily: p.scentFamily,
      families: splitFamilies(p.scentFamily),
      characteristic: p.characteristic,
      notes: productNotes(p),
      pairing: {
        curated: links.filter((l) => l.productId === p.id || l.pairedProductId === p.id).length,
        shown: picks.length,
        reasons,
      },
    }
  })

  const all = familyCounts(listed)
  const liveCounts = familyCounts(candidates)
  const listedNames = new Set(families.map((f) => lower(f.name)))
  const unlisted = new Map()
  for (const p of listed) {
    for (const t of splitFamilies(p.scentFamily)) {
      if (!listedNames.has(lower(t))) unlisted.set(t, (unlisted.get(t) || 0) + 1)
    }
  }

  const byId = new Map(products.map((p) => [p.id, p]))
  const brief = (p) => (p ? { id: p.id, name: p.name, status: p.status, family: p.family, category: p.category?.name || null, primaryImage: p.primaryImage } : null)

  res.json({
    families: families.map((f) => ({ ...f, products: all.get(lower(f.name)) || 0, live: liveCounts.get(lower(f.name)) || 0 })),
    familiesCustomised,
    unlistedFamilies: [...unlisted].map(([name, count]) => ({ name, products: count })),
    products: rows,
    pairings: links
      .map((l) => ({ id: l.id, sortOrder: l.sortOrder, createdAt: l.createdAt, a: brief(byId.get(l.productId)), b: brief(byId.get(l.pairedProductId)) }))
      .filter((l) => l.a && l.b),
    pairingRules,
    pairingDefaults: PAIRING_RULE_DEFAULTS,
    quiz: summariseQuizProfiles(profiles),
  })
}))

// ── Admin: pairings ──────────────────────────────────────────────────────────

router.post('/admin/pairings', requirePerm('products', 'write'), handle(async (req, res) => {
  const productId = String(req.body?.productId || '')
  const pairedProductId = String(req.body?.pairedProductId || '')
  if (!UUID.test(productId) || !UUID.test(pairedProductId)) return res.status(400).json({ error: 'Choose two products to pair.' })
  if (productId === pairedProductId) return res.status(400).json({ error: "A product can't be paired with itself." })

  const [a, b, existing] = await Promise.all([
    prisma.product.findUnique({ where: { id: productId }, select: { id: true, name: true } }),
    prisma.product.findUnique({ where: { id: pairedProductId }, select: { id: true, name: true } }),
    prisma.productPairing.findFirst({
      where: { OR: [{ productId, pairedProductId }, { productId: pairedProductId, pairedProductId: productId }] },
    }),
  ])
  if (!a || !b) return res.status(404).json({ error: 'One of those products no longer exists. Reload the page.' })
  if (existing) return res.status(409).json({ error: `${a.name} and ${b.name} are already paired.` })

  for (const p of [a, b]) {
    const count = await prisma.productPairing.count({ where: { OR: [{ productId: p.id }, { pairedProductId: p.id }] } })
    if (count >= MAX_PAIRINGS_PER_PRODUCT) {
      return res.status(400).json({ error: `${p.name} already has ${MAX_PAIRINGS_PER_PRODUCT} pairings, the most a product can have.` })
    }
  }

  const last = await prisma.productPairing.aggregate({ where: { productId }, _max: { sortOrder: true } })
  const pairing = await prisma.$transaction(async (tx) => {
    const row = await tx.productPairing.create({
      data: { productId, pairedProductId, sortOrder: (last._max.sortOrder ?? -1) + 1 },
    })
    await tx.auditLog.create({
      data: {
        adminUserId: req.adminId || null, action: 'ADD_PRODUCT_PAIRING', entity: 'Product', entityId: productId,
        details: { productId, pairedProductId },
      },
    })
    return row
  })
  res.status(201).json({ pairing })
}))

router.delete('/admin/pairings/:id', requirePerm('products', 'write'), handle(async (req, res) => {
  const { id } = req.params
  if (!UUID.test(id)) return res.status(404).json({ error: 'Pairing not found' })
  const row = await prisma.productPairing.findUnique({ where: { id } })
  if (!row) return res.status(404).json({ error: 'That pairing was already removed. Reload the page.' })
  await prisma.$transaction([
    prisma.productPairing.delete({ where: { id } }),
    prisma.auditLog.create({
      data: {
        adminUserId: req.adminId || null, action: 'REMOVE_PRODUCT_PAIRING', entity: 'Product', entityId: row.productId,
        details: { productId: row.productId, pairedProductId: row.pairedProductId },
      },
    }),
  ])
  res.json({ ok: true })
}))

// ── Admin: recommendation rules ──────────────────────────────────────────────

router.put('/admin/pairing-rules', requirePerm('products', 'write'), handle(async (req, res) => {
  const { rules, errors } = validatePairingRules(req.body?.rules)
  if (errors.length) return res.status(400).json({ error: errors[0], errors })
  await saveMerchSetting('pairings', rules, req.adminId)
  res.json({ rules })
}))

// What one product page would suggest, under the saved rules or draft ones.
router.post('/admin/pairing-preview', requirePerm('products', 'read'), handle(async (req, res) => {
  const productId = String(req.body?.productId || '')
  if (!UUID.test(productId)) return res.status(400).json({ error: 'Choose a product to preview.' })
  let rules = await getPairingRules()
  if (req.body?.rules) {
    const checked = validatePairingRules(req.body.rules)
    if (checked.errors.length) return res.status(400).json({ error: checked.errors[0], errors: checked.errors })
    rules = checked.rules
  }
  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: { ...PAIRING_SELECT, launchDate: true, retirementDate: true },
  })
  if (!product) return res.status(404).json({ error: 'Product not found' })

  const now = new Date()
  const live = visibleNow(product, now)
  const [candidates, links, badgeRules] = await Promise.all([loadPairingCandidates(now), loadPairingLinks(productId), getBadgeRules()])
  const sold = rules.autoFill && rules.autoOrder === 'bestselling'
    ? await unitsSold(candidates.map((c) => c.id), badgeRules.salesWindowDays)
    : new Map()
  const picks = live ? selectPairings(product, candidates, links, rules, sold) : []
  const details = picks.length
    ? await prisma.product.findMany({
      where: { id: { in: picks.map((p) => p.id) } },
      select: { id: true, name: true, family: true, primaryImage: true, scentFamily: true, category: { select: { name: true } } },
    })
    : []
  const byId = new Map(details.map((d) => [d.id, d]))
  res.json({
    rules,
    product: { id: product.id, name: product.name, live, scentFamily: product.scentFamily },
    picks: picks.map((p) => {
      const d = byId.get(p.id)
      return { ...p, name: d?.name, family: d?.family, category: d?.category?.name || null, primaryImage: d?.primaryImage, scentFamily: d?.scentFamily }
    }),
  })
}))

export default router

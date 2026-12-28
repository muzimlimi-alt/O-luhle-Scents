import prisma from './prisma.js'
import { giftSetWindow } from './giftSets.js'
import { SALES_STATUSES, salesSince } from './merchandising.js'
import { splitFamilies } from './merchRules.js'

/**
 * "Complete the Scent Experience": which products a product page suggests.
 *
 *   1. Curated pairings, in their set order. One row pairs two products, and
 *      it shows on both of their pages.
 *   2. With automatic suggestions on (pairing rules, lib/merchRules.js), the
 *      remaining slots fill with products that share a scent family, then
 *      (if enabled) products that share enough notes. With "other categories
 *      only", a perfume suggests candles and bath salts rather than perfumes.
 *      Each group goes one per category first, so the row spans product types.
 *
 * selectPairings() is pure, so the storefront route, the admin's coverage
 * report and its preview all make the same choice from the same data.
 */

// What selection needs to know about a product.
export const PAIRING_SELECT = {
  id: true,
  name: true,
  status: true,
  family: true,
  categoryId: true,
  scentFamily: true,
  topNotes: true,
  heartNotes: true,
  baseNotes: true,
  createdAt: true,
}

function parseNoteList(raw) {
  if (!raw) return []
  try {
    const value = JSON.parse(raw)
    return Array.isArray(value) ? value.map(String) : []
  } catch {
    return String(raw).split(',')
  }
}

export function productNotes(p) {
  return {
    top: parseNoteList(p.topNotes).map((n) => n.trim()).filter(Boolean),
    heart: parseNoteList(p.heartNotes).map((n) => n.trim()).filter(Boolean),
    base: parseNoteList(p.baseNotes).map((n) => n.trim()).filter(Boolean),
  }
}

const noteKeySet = (p) => {
  const { top, heart, base } = productNotes(p)
  return new Set([...top, ...heart, ...base].map((n) => n.toLowerCase()))
}

const newness = (p) => new Date(p.createdAt).getTime()

function spreadByCategory(list) {
  const seen = new Set()
  const first = []
  const rest = []
  for (const p of list) {
    if (seen.has(p.categoryId)) rest.push(p)
    else { seen.add(p.categoryId); first.push(p) }
  }
  return [...first, ...rest]
}

/**
 * @param product    the product whose page this is (PAIRING_SELECT fields)
 * @param candidates every product a visitor can see (ACTIVE, in its window)
 * @param links      ProductPairing rows, ordered by sortOrder then createdAt
 * @param rules      pairing rules
 * @param sold       Map productId → units sold (only for autoOrder 'bestselling')
 * @returns [{ id, reason: 'curated' | 'scentFamily' | 'notes', sharedNotes? }]
 */
export function selectPairings(product, candidates, links, rules, sold = new Map()) {
  const byId = new Map(candidates.map((c) => [c.id, c]))
  const curatedIds = [...new Set(
    links
      .filter((l) => l.productId === product.id || l.pairedProductId === product.id)
      .map((l) => (l.productId === product.id ? l.pairedProductId : l.productId)),
  )].filter((id) => id !== product.id)

  const picks = curatedIds.filter((id) => byId.has(id)).map((id) => ({ id, reason: 'curated' }))

  if (rules.autoFill && picks.length < rules.limit) {
    const taken = new Set([product.id, ...curatedIds])
    const pool = candidates.filter((c) =>
      !taken.has(c.id) && !(rules.crossCategoryOnly && product.categoryId && c.categoryId === product.categoryId))
    const rank = rules.autoOrder === 'bestselling'
      ? (a, b) => (sold.get(b.id) || 0) - (sold.get(a.id) || 0) || newness(b) - newness(a)
      : (a, b) => newness(b) - newness(a)

    const families = new Set(splitFamilies(product.scentFamily).map((f) => f.toLowerCase()))
    const familyMatches = families.size
      ? pool.filter((c) => splitFamilies(c.scentFamily).some((f) => families.has(f.toLowerCase())))
      : []
    picks.push(...spreadByCategory(familyMatches.sort(rank)).map((c) => ({ id: c.id, reason: 'scentFamily' })))

    if (rules.matchNotes) {
      const mine = noteKeySet(product)
      if (mine.size) {
        const inFamily = new Set(familyMatches.map((c) => c.id))
        const shared = new Map()
        for (const c of pool) {
          if (inFamily.has(c.id)) continue
          const { top, heart, base } = productNotes(c)
          const common = [...new Set([...top, ...heart, ...base])].filter((n) => mine.has(n.toLowerCase()))
          if (common.length >= rules.minSharedNotes) shared.set(c.id, common)
        }
        const noteMatches = pool.filter((c) => shared.has(c.id)).sort(rank)
        picks.push(...spreadByCategory(noteMatches).map((c) => ({ id: c.id, reason: 'notes', sharedNotes: shared.get(c.id) })))
      }
    }
  }
  return picks.slice(0, rules.limit)
}

// Every product a visitor can see, with what selection needs.
export function loadPairingCandidates(now = new Date()) {
  return prisma.product.findMany({
    where: { status: 'ACTIVE', AND: [giftSetWindow(now)] },
    select: PAIRING_SELECT,
  })
}

export function loadPairingLinks(productId) {
  return prisma.productPairing.findMany({
    where: productId ? { OR: [{ productId }, { pairedProductId: productId }] } : undefined,
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  })
}

// Paid-for units per product in the sales window (same rule as the
// Bestseller badge), for the 'bestselling' suggestion order.
export async function unitsSold(productIds, salesWindowDays) {
  if (!productIds.length) return new Map()
  const rows = await prisma.orderItem.findMany({
    where: {
      order: { status: { in: SALES_STATUSES }, createdAt: { gte: salesSince(new Date(), salesWindowDays) } },
      variant: { productId: { in: productIds } },
    },
    select: { quantity: true, variant: { select: { productId: true } } },
  })
  const sold = new Map()
  for (const r of rows) {
    const id = r.variant?.productId
    if (id) sold.set(id, (sold.get(id) || 0) + r.quantity)
  }
  return sold
}

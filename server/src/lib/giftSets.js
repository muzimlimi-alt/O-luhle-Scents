import prisma from './prisma.js'

/**
 * Gift sets — shared rules.
 *
 * A gift set is an ordinary Product with family GIFT_SET, one variant that
 * carries the bundle price and SKU, and BundleItem rows for its contents.
 *
 * - Price: the set variant's price, read server-side like any product.
 * - Stock: derived from the contents. The set variant's own Inventory row
 *   is never reserved or decremented; checkout reserves each component
 *   instead, through the same reserveStock path, so overselling is
 *   prevented by the same atomic UPDATE.
 * - Schedule: Product.launchDate / retirementDate bound when it can sell.
 * - Orders: each gift set line stores a bundleSnapshot of what was inside.
 */

export const isGiftSet = (product) => product?.family === 'GIFT_SET'

const unitsAvailable = (inv) => Math.max(0, (inv?.quantity ?? 0) - (inv?.reserved ?? 0))

const CONTENTS_INCLUDE = {
  orderBy: { sortOrder: 'asc' },
  include: {
    product: { select: { id: true, name: true, status: true, slug: true, primaryImage: true } },
    variant: { select: { id: true, size: true, sku: true, price: true, inventory: true } },
  },
}

/** Prisma filter: visitors only see gift sets inside their launch/retirement window. */
export function giftSetWindow(now = new Date()) {
  return {
    OR: [
      { family: { not: 'GIFT_SET' } },
      {
        AND: [
          { OR: [{ launchDate: null }, { launchDate: { lte: now } }] },
          { OR: [{ retirementDate: null }, { retirementDate: { gt: now } }] },
        ],
      },
    ],
  }
}

/** 'scheduled' | 'expired' | 'live' for a product's launch/retirement window. */
export function scheduleState(product, now = new Date()) {
  if (product.launchDate && new Date(product.launchDate) > now) return 'scheduled'
  if (product.retirementDate && new Date(product.retirementDate) <= now) return 'expired'
  return 'live'
}

/** Complete sets the component stock can make; 0 when anything is missing. */
export function buildableSets(contents) {
  if (!contents?.length) return 0
  return Math.min(...contents.map((c) => (
    c.variant && c.product?.status === 'ACTIVE' ? Math.floor(unitsAvailable(c.variant.inventory) / c.quantity) : 0
  )))
}

/** Map of productId -> contents, for the gift sets among productIds. */
export async function loadContents(productIds, db = prisma) {
  if (!productIds.length) return new Map()
  const rows = await db.bundleItem.findMany({
    where: { bundleId: { in: productIds } },
    ...CONTENTS_INCLUDE,
  })
  const map = new Map()
  for (const r of rows) {
    if (!map.has(r.bundleId)) map.set(r.bundleId, [])
    map.get(r.bundleId).push(r)
  }
  return map
}

/**
 * Why a gift set can't be sold right now, or null when it can.
 * `quantity` is how many sets are wanted.
 */
export function giftSetProblem(product, contents, quantity = 1) {
  if (product.status !== 'ACTIVE') return `${product.name} is not available`
  const when = scheduleState(product)
  if (when === 'scheduled') return `${product.name} is not on sale yet`
  if (when === 'expired') return `${product.name} is no longer available`
  if (!contents?.length) return `${product.name} is not available`
  if (buildableSets(contents) < quantity) return `Not enough stock to make ${quantity} × ${product.name}`
  return null
}

/** Frozen record of a set's contents for an order line. */
export function bundleSnapshot(contents) {
  return contents.map((c) => ({
    productId: c.productId,
    variantId: c.variantId,
    name: c.product?.name,
    size: c.variant?.size,
    sku: c.variant?.sku,
    quantity: c.quantity,
    unitPrice: c.variant ? Number(c.variant.price) : null,
  }))
}

/**
 * The stock movements an order line implies: its own variant for a normal
 * product, or each component (× line quantity) for a gift set line.
 */
export function stockLines(item) {
  const snap = Array.isArray(item.bundleSnapshot) ? item.bundleSnapshot : null
  if (!snap?.length) return [{ variantId: item.variantId, quantity: item.quantity, name: item.productNameSnapshot, size: item.variantLabelSnapshot }]
  return snap
    .filter((c) => c.variantId)
    .map((c) => ({ variantId: c.variantId, quantity: c.quantity * item.quantity, name: c.name, size: c.size }))
}

/**
 * For admin reads: each gift set gets `giftSet` with the figures the Gift
 * Sets page uses — sets its contents can make, schedule state, unpublished
 * contents. The variants keep their real (unused) inventory, so an edit form
 * fed from the same response never saves a derived count.
 * Mutates and returns the products array.
 */
export async function attachGiftSetStock(products) {
  const sets = products.filter(isGiftSet)
  if (!sets.length) return products
  const contents = await loadContents(sets.map((p) => p.id))
  for (const p of sets) {
    const c = contents.get(p.id) || []
    p.giftSet = {
      buildable: buildableSets(c),
      schedule: scheduleState(p),
      inactiveItems: c.filter((i) => i.product?.status !== 'ACTIVE').length,
    }
  }
  return products
}

/**
 * For storefront reads: give each gift set variant an inventory figure
 * derived from its contents, so stock badges and "add to cart" behave.
 * Mutates and returns the products array.
 */
export async function applyDerivedStock(products) {
  const sets = products.filter(isGiftSet)
  if (!sets.length) return products
  const contents = await loadContents(sets.map((p) => p.id))
  for (const p of sets) {
    const c = contents.get(p.id) || []
    const live = p.status === 'ACTIVE' && scheduleState(p) === 'live'
    const units = live ? buildableSets(c) : 0
    p.variants = (p.variants || []).map((v) => ({
      ...v,
      inventory: v.inventory ? { ...v.inventory, quantity: units, reserved: 0 } : { quantity: units, reserved: 0, lowStockThreshold: 0 },
    }))
    p.giftSet = {
      itemCount: c.reduce((s, i) => s + i.quantity, 0),
      contentsValue: Math.round(c.reduce((s, i) => s + Number(i.variant?.price ?? 0) * i.quantity, 0) * 100) / 100,
      availability: !live ? scheduleState(p) : units > 0 ? 'in_stock' : 'out_of_stock',
    }
  }
  return products
}

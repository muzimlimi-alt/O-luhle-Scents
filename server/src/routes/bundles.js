import { Router } from 'express'
import crypto from 'crypto'
import prisma from '../lib/prisma.js'
import { downscaleUploads } from '../lib/imageDownscale.js'
import { convertPrice } from '../lib/currencyService.js'
import { requirePerm } from '../middleware/auth.js'
import { generateUniqueProductSlug } from '../lib/slug.js'
import { syncProductMedia } from '../lib/mediaService.js'
import { buildableSets, scheduleState } from '../lib/giftSets.js'
import { productImageUpload, validateProductImages } from './products.js'

// Gift sets are ordinary products with family GIFT_SET: one variant holds
// the bundle price and SKU, BundleItem rows hold the contents. Stock comes
// from the contents (lib/giftSets.js), so the set variant has no inventory
// row of its own. Admin routes live under /admin/sets; the public read is
// GET /:productId.

const router = Router()

const MAX_ITEMS = 30
const MAX_QTY = 99
const MAX_PRICE = 1_000_000
const STATUSES = ['ACTIVE', 'DRAFT', 'ARCHIVED']

const bad = (message) => Object.assign(new Error(message), { status: 400 })
const round2 = (n) => Math.round(n * 100) / 100
const available = (inv) => Math.max(0, (inv?.quantity ?? 0) - (inv?.reserved ?? 0))

const SET_INCLUDE = {
  category: { select: { id: true, name: true } },
  variants: { orderBy: { price: 'asc' } },
  bundleContents: {
    orderBy: { sortOrder: 'asc' },
    include: {
      product: { select: { id: true, name: true, primaryImage: true, status: true, family: true } },
      variant: { select: { id: true, size: true, volume: true, uom: true, price: true, sku: true, inventory: true } },
    },
  },
}

// Admin view of one set, with the figures the list and editor show.
function shapeSet({ bundleContents, ...set }) {
  const items = bundleContents.map((i) => ({
    id: i.id,
    productId: i.productId,
    variantId: i.variantId,
    quantity: i.quantity,
    product: i.product,
    variant: i.variant ? { ...i.variant, price: Number(i.variant.price), available: available(i.variant.inventory), inventory: undefined } : null,
  }))
  const contentsValue = round2(items.reduce((sum, i) => sum + (i.variant?.price ?? 0) * i.quantity, 0))
  const setPrice = set.variants.length ? Number(set.variants[0].price) : null
  return {
    ...set,
    theme: set.type || '',
    items,
    itemCount: items.reduce((s, i) => s + i.quantity, 0),
    contentsValue,
    setPrice,
    saving: setPrice != null && contentsValue > setPrice ? round2(contentsValue - setPrice) : 0,
    buildable: buildableSets(bundleContents),
    schedule: scheduleState(set),
    inactiveItems: items.filter((i) => i.product.status !== 'ACTIVE').length,
  }
}

async function loadSet(id, db = prisma) {
  const set = await db.product.findUnique({ where: { id }, include: SET_INCLUDE })
  return set && set.family === 'GIFT_SET' ? shapeSet(set) : null
}

async function audit(db, req, action, entityId, details) {
  await db.auditLog.create({ data: { adminUserId: req.adminId, action, entity: 'Product', entityId, details } })
}

// ── Validation ────────────────────────────────────────────────────────────

// Contents: [{ productId, variantId, quantity }] in display order. Repeats of
// a size are merged into one line; sizes must belong to their product; no
// gift set may sit inside a gift set.
async function cleanContents(items, bundleId) {
  if (!Array.isArray(items)) throw bad('items must be a list')
  if (items.length > MAX_ITEMS) throw bad(`A gift set can hold at most ${MAX_ITEMS} items`)

  const merged = new Map()
  for (const raw of items) {
    const quantity = Number(raw?.quantity)
    if (!raw?.productId || !raw?.variantId) throw bad('Each item needs a product and a size')
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QTY) {
      throw bad(`Quantities must be whole numbers from 1 to ${MAX_QTY}`)
    }
    const key = `${raw.productId}:${raw.variantId}`
    const prev = merged.get(key)
    merged.set(key, { productId: raw.productId, variantId: raw.variantId, quantity: Math.min(MAX_QTY, (prev?.quantity || 0) + quantity) })
  }
  const clean = [...merged.values()]
  if (bundleId && clean.some((i) => i.productId === bundleId)) throw bad('A gift set cannot contain itself')

  const variants = await prisma.productVariant.findMany({
    where: { id: { in: clean.map((i) => i.variantId) } },
    select: { id: true, productId: true, product: { select: { family: true, name: true } } },
  })
  const byId = new Map(variants.map((v) => [v.id, v]))
  for (const i of clean) {
    const v = byId.get(i.variantId)
    if (!v || v.productId !== i.productId) throw bad('One of the chosen sizes no longer exists. Reload and try again.')
    if (v.product.family === 'GIFT_SET') throw bad(`"${v.product.name}" is a gift set itself and cannot go inside another set`)
  }
  return clean
}

const optionalText = (v, max, label) => {
  if (v === undefined) return undefined
  const s = String(v ?? '').trim()
  if (s.length > max) throw bad(`${label} must be ${max} characters or fewer`)
  return s || null
}
const optionalDate = (v, label) => {
  if (v === undefined) return undefined
  if (v === null || v === '') return null
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) throw bad(`${label} is not a valid date`)
  return d
}

// Fields the editor sends. Unknown keys are ignored; prices come only from
// here and are re-read from the database everywhere else.
async function cleanDetails(body, { creating, current } = {}) {
  const out = {}
  const name = optionalText(body.name, 150, 'Name')
  if (creating || name !== undefined) {
    if (!name) throw bad('Give the gift set a name')
    out.name = name
  }
  const text = {
    description: optionalText(body.description, 5000, 'Description'),
    shortDescription: optionalText(body.shortDescription, 300, 'Short description'),
    type: optionalText(body.theme, 150, 'Theme'),
    metaTitle: optionalText(body.metaTitle, 70, 'SEO title'),
    metaDescription: optionalText(body.metaDescription, 180, 'SEO description'),
  }
  for (const [k, v] of Object.entries(text)) if (v !== undefined) out[k] = v

  out.launchDate = optionalDate(body.launchDate, 'Start date')
  out.retirementDate = optionalDate(body.retirementDate, 'End date')
  const start = out.launchDate !== undefined ? out.launchDate : current?.launchDate
  const end = out.retirementDate !== undefined ? out.retirementDate : current?.retirementDate
  if (start && end && end <= start) throw bad('The end date must be after the start date')
  if (out.launchDate === undefined) delete out.launchDate
  if (out.retirementDate === undefined) delete out.retirementDate

  if (body.isFeatured !== undefined) out.isFeatured = Boolean(body.isFeatured)
  if (body.featuredOrder !== undefined) {
    const n = Number(body.featuredOrder)
    if (!Number.isInteger(n) || n < 0 || n > 9999) throw bad('Display order must be a whole number from 0 to 9999')
    out.featuredOrder = n
  }
  if (body.giftOrder !== undefined) {
    const n = Number(body.giftOrder)
    if (!Number.isInteger(n) || n < 0 || n > 9999) throw bad('Gift position must be a whole number from 0 to 9999')
    out.giftOrder = n
  }
  if (body.categoryId !== undefined) {
    if (body.categoryId) {
      const cat = await prisma.category.findUnique({ where: { id: String(body.categoryId) }, select: { id: true } })
      if (!cat) throw bad('That category no longer exists')
    }
    out.categoryId = body.categoryId || null
  }

  let price
  if (creating || body.price !== undefined) {
    price = Number(body.price)
    if (!Number.isFinite(price) || price <= 0 || price > MAX_PRICE) throw bad('Enter a set price greater than R0')
    price = round2(price)
  }
  const sku = optionalText(body.sku, 100, 'SKU')
  return { product: out, price, sku: sku || undefined }
}

async function uniqueSku(base, excludeVariantId) {
  const stem = String(base).toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'GIFT-SET'
  for (let attempt = 0; attempt < 5; attempt++) {
    const sku = attempt === 0 ? stem : `${stem}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
    const clash = await prisma.productVariant.findFirst({ where: { sku, ...(excludeVariantId ? { id: { not: excludeVariantId } } : {}) }, select: { id: true } })
    if (!clash) return sku
  }
  throw bad('Could not make a unique SKU; enter one yourself')
}

// Publishing needs something to sell.
function publishProblem(set) {
  if (!set.items.length) return 'Add at least one item before publishing'
  if (!(set.setPrice > 0)) return 'Set a price before publishing'
  if (set.inactiveItems) return 'Every item in the set must be a published product'
  return null
}

const handle = (fn) => async (req, res, next) => {
  try { await fn(req, res) } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message })
    next(err)
  }
}

// ── Admin ─────────────────────────────────────────────────────────────────
// Declared before /:productId so "admin" is never read as a product id.

router.get('/admin/sets', requirePerm('products', 'read'), handle(async (req, res) => {
  const sets = await prisma.product.findMany({
    where: { family: 'GIFT_SET' },
    orderBy: [{ isFeatured: 'desc' }, { featuredOrder: 'asc' }, { name: 'asc' }],
    include: SET_INCLUDE,
  })
  res.json({ sets: sets.map(shapeSet) })
}))

router.get('/admin/sets/:id', requirePerm('products', 'read'), handle(async (req, res) => {
  const set = await loadSet(req.params.id)
  if (!set) return res.status(404).json({ error: 'Gift set not found' })
  res.json(set)
}))

// Product picker for the contents editor: sellable sizes with price and stock.
router.get('/admin/catalogue', requirePerm('products', 'read'), handle(async (req, res) => {
  const search = String(req.query.search || '').trim().slice(0, 100)
  const products = await prisma.product.findMany({
    where: {
      family: { not: 'GIFT_SET' },
      status: { not: 'ARCHIVED' },
      ...(search ? { OR: [{ name: { contains: search, mode: 'insensitive' } }, { variants: { some: { sku: { contains: search, mode: 'insensitive' } } } }] } : {}),
    },
    orderBy: { name: 'asc' },
    take: 25,
    select: {
      id: true, name: true, primaryImage: true, status: true, family: true,
      variants: { orderBy: { price: 'asc' }, select: { id: true, size: true, sku: true, price: true, inventory: true } },
    },
  })
  res.json({
    products: products.map((p) => ({
      ...p,
      variants: p.variants.map((v) => ({ id: v.id, size: v.size, sku: v.sku, price: Number(v.price), available: available(v.inventory) })),
    })),
  })
}))

router.post('/admin/sets', requirePerm('products', 'write'), handle(async (req, res) => {
  const { product, price, sku } = await cleanDetails(req.body || {}, { creating: true })
  const contents = req.body?.items ? await cleanContents(req.body.items) : []
  const slug = await generateUniqueProductSlug(product.name)
  const variantSku = sku ? await uniqueSku(sku) : await uniqueSku(`GIFT-${slug}`)

  const created = await prisma.$transaction(async (tx) => {
    const p = await tx.product.create({
      data: {
        ...product,
        slug,
        family: 'GIFT_SET',
        type: product.type ?? 'Gift Set',
        brand: 'TOCA',
        status: 'DRAFT',
        variants: { create: [{ size: 'Gift set', price, sku: variantSku, uom: 'piece', volume: 0 }] },
      },
    })
    if (contents.length) {
      await tx.bundleItem.createMany({
        data: contents.map((i, idx) => ({ bundleId: p.id, productId: i.productId, variantId: i.variantId, quantity: i.quantity, sortOrder: idx })),
      })
    }
    await audit(tx, req, 'CREATE_GIFT_SET', p.id, { name: p.name, price, items: contents })
    return p
  })
  res.status(201).json(await loadSet(created.id))
}))

router.patch('/admin/sets/:id', requirePerm('products', 'write'), handle(async (req, res) => {
  const current = await prisma.product.findUnique({ where: { id: req.params.id }, include: { variants: { orderBy: { price: 'asc' } } } })
  if (!current || current.family !== 'GIFT_SET') return res.status(404).json({ error: 'Gift set not found' })

  const { product, price, sku } = await cleanDetails(req.body || {}, { current })
  const contents = req.body?.items !== undefined ? await cleanContents(req.body.items, current.id) : undefined
  if (product.name && product.name !== current.name) product.slug = await generateUniqueProductSlug(product.name, current.id)
  const variant = current.variants[0]
  const variantSku = sku && sku !== variant?.sku ? await uniqueSku(sku, variant?.id) : undefined

  await prisma.$transaction(async (tx) => {
    if (Object.keys(product).length) await tx.product.update({ where: { id: current.id }, data: product })
    if (variant && (price !== undefined || variantSku)) {
      await tx.productVariant.update({ where: { id: variant.id }, data: { ...(price !== undefined ? { price } : {}), ...(variantSku ? { sku: variantSku } : {}) } })
    } else if (!variant && price !== undefined) {
      await tx.productVariant.create({ data: { productId: current.id, size: 'Gift set', price, sku: await uniqueSku(`GIFT-${current.slug || current.name}`), uom: 'piece', volume: 0 } })
    }
    if (contents) {
      await tx.bundleItem.deleteMany({ where: { bundleId: current.id } })
      if (contents.length) {
        await tx.bundleItem.createMany({
          data: contents.map((i, idx) => ({ bundleId: current.id, productId: i.productId, variantId: i.variantId, quantity: i.quantity, sortOrder: idx })),
        })
      }
    }
    await audit(tx, req, 'UPDATE_GIFT_SET', current.id, {
      name: product.name || current.name,
      fields: Object.keys(product),
      ...(price !== undefined ? { price, previousPrice: variant ? Number(variant.price) : null } : {}),
      ...(contents ? { items: contents } : {}),
    })
  })

  const saved = await loadSet(current.id)
  // An emptied or broken set can't stay on sale.
  if (saved.status === 'ACTIVE' && publishProblem(saved)) {
    await prisma.product.update({ where: { id: saved.id }, data: { status: 'DRAFT' } })
    saved.status = 'DRAFT'
    saved.unpublishedReason = publishProblem(saved)
  }
  res.json(saved)
}))

// Publish (ACTIVE), unpublish (DRAFT) or archive (ARCHIVED). No hard delete:
// past orders reference the set.
router.patch('/admin/sets/:id/status', requirePerm('products', 'write'), handle(async (req, res) => {
  const status = String(req.body?.status || '').toUpperCase()
  if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Unknown status' })
  const set = await loadSet(req.params.id)
  if (!set) return res.status(404).json({ error: 'Gift set not found' })
  if (status === 'ACTIVE') {
    const problem = publishProblem(set)
    if (problem) return res.status(400).json({ error: problem })
  }
  await prisma.$transaction(async (tx) => {
    await tx.product.update({ where: { id: set.id }, data: { status } })
    await audit(tx, req, 'SET_GIFT_SET_STATUS', set.id, { name: set.name, from: set.status, to: status })
  })
  res.json(await loadSet(set.id))
}))

router.post('/admin/sets/:id/duplicate', requirePerm('products', 'write'), handle(async (req, res) => {
  const set = await loadSet(req.params.id)
  if (!set) return res.status(404).json({ error: 'Gift set not found' })
  const name = `${set.name} (copy)`.slice(0, 150)
  const slug = await generateUniqueProductSlug(name)
  const copy = await prisma.$transaction(async (tx) => {
    const p = await tx.product.create({
      data: {
        name, slug, family: 'GIFT_SET', status: 'DRAFT', brand: set.brand,
        description: set.description, shortDescription: set.shortDescription, type: set.type,
        categoryId: set.categoryId, primaryImage: set.primaryImage, images: set.images,
        metaTitle: set.metaTitle, metaDescription: set.metaDescription,
        launchDate: set.launchDate, retirementDate: set.retirementDate,
        variants: { create: [{ size: 'Gift set', price: set.setPrice || 0, sku: await uniqueSku(`GIFT-${slug}`), uom: 'piece', volume: 0 }] },
      },
    })
    if (set.items.length) {
      await tx.bundleItem.createMany({
        data: set.items.map((i, idx) => ({ bundleId: p.id, productId: i.productId, variantId: i.variantId, quantity: i.quantity, sortOrder: idx })),
      })
    }
    if (set.primaryImage) await syncProductMedia(tx, p.id, [set.primaryImage])
    await audit(tx, req, 'DUPLICATE_GIFT_SET', p.id, { name, from: set.id })
    return p
  })
  res.status(201).json(await loadSet(copy.id))
}))

// Main image. Same storage and file-signature checks as product images.
router.post('/admin/sets/:id/image', requirePerm('products', 'write'),
  productImageUpload.array('images', 1), validateProductImages,
  downscaleUploads({ maxDim: 2000, maxBytes: 600 * 1024 }),
  handle(async (req, res) => {
    const set = await prisma.product.findUnique({ where: { id: req.params.id }, select: { id: true, family: true, name: true } })
    if (!set || set.family !== 'GIFT_SET') return res.status(404).json({ error: 'Gift set not found' })
    const file = req.files?.[0]
    const filename = file?.filename || null // no file = remove the image
    await prisma.$transaction(async (tx) => {
      await tx.product.update({ where: { id: set.id }, data: { primaryImage: filename, images: JSON.stringify(filename ? [filename] : []) } })
      await syncProductMedia(tx, set.id, filename ? [filename] : [])
      await audit(tx, req, 'UPDATE_GIFT_SET_IMAGE', set.id, { name: set.name, image: filename })
    })
    res.json(await loadSet(set.id))
  }))

// ── Public ────────────────────────────────────────────────────────────────

// GET /api/bundles/:productId — a published set's contents for its product
// page, with the combined price of the items bought separately.
router.get('/:productId', async (req, res, next) => {
  try {
    const currency = req.query.currency || 'ZAR'
    const product = await prisma.product.findUnique({
      where: { id: req.params.productId },
      select: { id: true, family: true, status: true, launchDate: true, retirementDate: true, variants: { select: { price: true }, orderBy: { price: 'asc' }, take: 1 } }
    })

    if (!product || product.family !== 'GIFT_SET' || product.status !== 'ACTIVE' || scheduleState(product) !== 'live') {
      return res.json({ items: [] })
    }

    const items = await prisma.bundleItem.findMany({
      where: { bundleId: product.id },
      orderBy: { sortOrder: 'asc' },
      include: {
        product: { select: { id: true, name: true, primaryImage: true, family: true, brand: true, type: true, status: true } },
        variant: { select: { id: true, size: true, volume: true, uom: true, price: true, inventory: true } }
      }
    })

    const contentsValue = items.reduce((sum, i) => sum + Number(i.variant?.price ?? 0) * i.quantity, 0)
    const setPrice = product.variants[0] ? Number(product.variants[0].price) : 0
    const buildable = buildableSets(items)

    const result = await Promise.all(items.map(async (item) => ({
      id: item.id,
      quantity: item.quantity,
      // Link only to products a visitor can actually open.
      product: { ...item.product, linkable: item.product.status === 'ACTIVE', status: undefined },
      variant: item.variant ? {
        id: item.variant.id,
        size: item.variant.size,
        volume: item.variant.volume,
        uom: item.variant.uom,
        price: await convertPrice(item.variant.price, currency),
        currency
      } : null
    })))

    res.json({
      items: result,
      contentsValue: await convertPrice(round2(contentsValue), currency),
      saving: contentsValue > setPrice ? await convertPrice(round2(contentsValue - setPrice), currency) : 0,
      inStock: buildable > 0,
      currency,
    })
  } catch (err) {
    next(err)
  }
})

export default router

// The Scent Journal — editorial blog for the storefront.
//
// Public GET /api/journal and GET /api/journal/:slugOrId (unauthed) power
// /journal.html and the article detail pages; everything else is admin-only
// and gated through requirePerm('journal', …). Mirrors the shape of
// admin_collections.js so the two read the same way.
//
// Bodies are authored in Markdown (bodyMarkdown) and rendered to sanitized
// HTML (bodyHtml) here, server-side, because the storefront injects bodyHtml
// with innerHTML. See lib/journalContent.js.

import { Router } from 'express'
import multer from 'multer'
import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'
import prisma from '../lib/prisma.js'
import { downscaleUploads } from '../lib/imageDownscale.js'
import { requirePerm, getAdminFromRequest } from '../middleware/auth.js'
import { generateUniqueJournalSlug, slugify } from '../lib/slug.js'
import { markdownToSafeHtml, journalPlainText, estimateReadMinutes } from '../lib/journalContent.js'
import { isWin1252Safe } from '../lib/merchRules.js'

import { dataDir } from '../lib/paths.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const journalImageDir = dataDir('images/journal')
if (!fs.existsSync(journalImageDir)) fs.mkdirSync(journalImageDir, { recursive: true })

const imageStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, journalImageDir),
  filename: (req, file, cb) => {
    const stamp = Date.now()
    const clean = file.originalname.replace(/\s+/g, '_').replace(/[^A-Za-z0-9._-]/g, '')
    cb(null, `${stamp}_${clean}`)
  },
})

const imageUpload = multer({
  storage: imageStorage,
  limits: { fileSize: 8 * 1024 * 1024 }, // 8 MB — editorial cover crops
  fileFilter: (req, file, cb) => {
    const ok = /^image\/(jpe?g|png|webp)$/i.test(file.mimetype) ||
      /\.(jpe?g|png|webp)$/i.test(file.originalname)
    cb(ok ? null : new Error('Only JPG, PNG or WebP images are allowed'), ok)
  },
})

const router = Router()

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const RESERVED_SLUGS = new Set(['topics', 'admin'])

// Light projection for list views — never ships the (potentially large) body.
const LIST_SELECT = {
  id: true, title: true, slug: true, tag: true, excerpt: true,
  coverImage: true, authorName: true, readMinutes: true,
  status: true, featured: true, displayOrder: true,
  publishedAt: true, updatedAt: true, createdAt: true,
  _count: { select: { products: true } },
}

// ── Article types ──────────────────────────────────────────────────────────
// The "tag" an article carries is chosen from a managed list, so the
// storefront's type filter never splits one type into two spellings. The list
// lives in GlobalSetting (group 'journal') as a JSON array, in display order.
// Unset → the defaults below; an empty saved list stays empty.
const TOPICS_KEY = 'journal_topics'
const TOPICS_GROUP = 'journal'
export const DEFAULT_TOPICS = Object.freeze(['Fragrance 101', 'Ritual', 'Wear & Care', 'Scent Stories', 'Guides & Quizzes'])
export const TOPIC_LIMITS = Object.freeze({ count: 20, length: 40 })

// Products an article can feature ("Featured in this story").
export const MAX_FEATURED_PRODUCTS = 12

const badRequest = (message) => Object.assign(new Error(message), { status: 400 })

export async function readTopics(db = prisma) {
  const row = await db.globalSetting.findUnique({ where: { key: TOPICS_KEY } })
  if (!row || row.value == null || row.value === '') return [...DEFAULT_TOPICS]
  try {
    const list = JSON.parse(row.value)
    if (Array.isArray(list)) return list.filter((t) => typeof t === 'string' && t.trim())
  } catch { /* fall through to defaults */ }
  return [...DEFAULT_TOPICS]
}

// Clean + validate a submitted list. Returns { topics, errors }.
export function validateTopics(raw) {
  const errors = []
  if (!Array.isArray(raw)) return { topics: [], errors: ['Send the types as a list.'] }
  if (raw.length > TOPIC_LIMITS.count) errors.push(`Keep it to ${TOPIC_LIMITS.count} types or fewer.`)
  const topics = []
  const seen = new Set()
  raw.forEach((value, i) => {
    const name = String(value ?? '').replace(/\s+/g, ' ').trim()
    const where = `Type ${i + 1}`
    if (!name) { errors.push(`${where} is empty.`); return }
    if (name.length > TOPIC_LIMITS.length) errors.push(`"${name}" is longer than ${TOPIC_LIMITS.length} characters.`)
    if (!isWin1252Safe(name)) errors.push(`"${name}" has a character the database can't store (emoji or non-Latin script).`)
    const key = name.toLowerCase()
    if (seen.has(key)) errors.push(`"${name}" is listed twice.`)
    seen.add(key)
    topics.push(name)
  })
  return { topics, errors }
}

// Ordered, de-duplicated product ids from a request body, checked to exist.
async function readProductIds(raw) {
  if (!Array.isArray(raw)) throw badRequest('Featured products must be a list.')
  const ids = []
  for (const v of raw) {
    const id = String(v || '').trim()
    if (!UUID_RE.test(id)) throw badRequest('One of the featured products is not valid.')
    if (!ids.includes(id)) ids.push(id)
  }
  if (ids.length > MAX_FEATURED_PRODUCTS) {
    throw badRequest(`An article can feature up to ${MAX_FEATURED_PRODUCTS} products.`)
  }
  if (ids.length) {
    const found = await prisma.product.count({ where: { id: { in: ids } } })
    if (found !== ids.length) throw badRequest('One of the featured products no longer exists.')
  }
  return ids
}

// Storefront-safe projection of an article's featured products, in order.
const FEATURED_INCLUDE = {
  products: {
    orderBy: { position: 'asc' },
    select: {
      product: { select: { id: true, name: true, slug: true, primaryImage: true, family: true, status: true } },
    },
  },
}
function withFeatured(article, { publicView }) {
  const { products = [], ...rest } = article
  const featuredProducts = products
    .map((row) => row.product)
    .filter((p) => p && (!publicView || p.status === 'ACTIVE'))
  return { ...rest, featuredProducts }
}

// Public list order: featured first, then the editor's manual order, then most
// recently published. Admin uses the same ordering so the list matches what
// the storefront shows.
const LIST_ORDER = [
  { featured: 'desc' },
  { displayOrder: 'asc' },
  { publishedAt: 'desc' },
  { createdAt: 'desc' },
]

// Best-effort audit — a logging failure must never fail the mutation.
async function audit(req, { action, entityId, details }) {
  try {
    await prisma.auditLog.create({
      data: {
        adminUserId: req.adminId || null,
        action,
        entity: 'JournalArticle',
        entityId: entityId || null,
        details: details || null,
      },
    })
  } catch (err) {
    console.warn('[journal audit]', action, err.message)
  }
}

const toInt = (v) => {
  const n = parseInt(v, 10)
  return Number.isFinite(n) ? n : null
}

// ─── GET /api/journal ──────────────────────────────────────────────────────
// Public sees PUBLISHED only; a signed-in admin sees every status.
// ?product=<uuid> → only articles that feature that product (product pages'
// "From the Journal"), most recent first. ?limit=1..50 caps the list.
router.get('/', async (req, res, next) => {
  try {
    const isAdmin = !!(await getAdminFromRequest(req))
    const where = isAdmin ? {} : { status: 'PUBLISHED' }

    const productId = typeof req.query.product === 'string' ? req.query.product.trim() : ''
    if (productId) {
      if (!UUID_RE.test(productId)) return res.json([])
      where.products = { some: { productId } }
    }
    const limit = Math.min(Math.max(toInt(req.query.limit) ?? 200, 1), 200)

    const articles = await prisma.journalArticle.findMany({
      where,
      orderBy: productId ? [{ publishedAt: 'desc' }, { createdAt: 'desc' }] : LIST_ORDER,
      take: productId ? Math.min(limit, 50) : limit,
      select: LIST_SELECT,
    })
    res.json(articles)
  } catch (err) {
    next(err)
  }
})

// ─── GET /api/journal/topics ───────────────────────────────────────────────
// The managed list of article types, in display order. Public: the storefront
// uses it to order the type filter.
router.get('/topics', async (req, res, next) => {
  try {
    res.json({ topics: await readTopics() })
  } catch (err) {
    next(err)
  }
})

// ─── PUT /api/journal/topics (journal:write) ───────────────────────────────
// Body: { topics: string[], renames?: [{ from, to }] }. A rename moves every
// article from the old type to the new one in the same transaction. Removing
// a type that articles still use is refused, so no article loses its type
// silently.
router.put('/topics', requirePerm('journal', 'write'), async (req, res, next) => {
  try {
    const { topics, errors } = validateTopics(req.body?.topics)
    if (errors.length) return res.status(400).json({ error: errors[0], errors })

    const current = await readTopics()
    const renames = []
    for (const r of Array.isArray(req.body?.renames) ? req.body.renames : []) {
      const from = String(r?.from ?? '').trim()
      const to = String(r?.to ?? '').replace(/\s+/g, ' ').trim()
      if (!from || !to || from === to) continue
      if (!topics.includes(to)) return res.status(400).json({ error: `"${to}" must be in the list to rename "${from}" to it.` })
      renames.push({ from, to })
    }

    const renamedFrom = new Set(renames.map((r) => r.from))
    const removed = current.filter((t) => !topics.includes(t) && !renamedFrom.has(t))
    for (const topic of removed) {
      const inUse = await prisma.journalArticle.count({ where: { tag: topic } })
      if (inUse) {
        return res.status(400).json({
          error: `"${topic}" is used by ${inUse} article${inUse === 1 ? '' : 's'}. Rename it instead, or move ${inUse === 1 ? 'that article' : 'those articles'} to another type first.`,
        })
      }
    }

    const moved = await prisma.$transaction(async (tx) => {
      let count = 0
      for (const { from, to } of renames) {
        const r = await tx.journalArticle.updateMany({ where: { tag: from }, data: { tag: to } })
        count += r.count
      }
      const value = JSON.stringify(topics)
      await tx.globalSetting.upsert({
        where: { key: TOPICS_KEY },
        update: { value, group: TOPICS_GROUP },
        create: { key: TOPICS_KEY, value, group: TOPICS_GROUP },
      })
      return count
    })

    await audit(req, { action: 'JOURNAL_TOPICS_UPDATE', entityId: null, details: { topics, renames, removed, articlesMoved: moved } })
    res.json({ topics, articlesMoved: moved })
  } catch (err) {
    next(err)
  }
})

// ─── GET /api/journal/admin/products (journal:read) ────────────────────────
// Product options for the article editor's "Featured products" picker.
router.get('/admin/products', requirePerm('journal', 'read'), async (req, res, next) => {
  try {
    const products = await prisma.product.findMany({
      where: { status: { not: 'ARCHIVED' } },
      select: { id: true, name: true, family: true, status: true, primaryImage: true, category: { select: { name: true } } },
      orderBy: { name: 'asc' },
    })
    res.json(products.map(({ category, ...p }) => ({ ...p, category: category?.name || null })))
  } catch (err) {
    next(err)
  }
})

// ─── GET /api/journal/:slugOrId ────────────────────────────────────────────
// Full article incl. rendered body and its featured products. Public →
// PUBLISHED only (404 otherwise), active products only; admin → any status, so
// drafts can be previewed from the dashboard.
router.get('/:slugOrId', async (req, res, next) => {
  try {
    const { slugOrId } = req.params
    const where = UUID_RE.test(slugOrId) ? { id: slugOrId } : { slug: slugOrId }
    const article = await prisma.journalArticle.findUnique({ where, include: FEATURED_INCLUDE })
    if (!article) return res.status(404).json({ error: 'Article not found' })

    const isAdmin = !!(await getAdminFromRequest(req))
    if (!isAdmin && article.status !== 'PUBLISHED') {
      return res.status(404).json({ error: 'Article not found' })
    }
    res.json(withFeatured(article, { publicView: !isAdmin }))
  } catch (err) {
    next(err)
  }
})

// Shared field extraction for create + update. Returns a Prisma data object
// for only the keys present in the body (so PATCH stays partial), plus derives
// slug/body/read-time/publishedAt where appropriate.
async function buildWriteData(body, { existing = null } = {}) {
  const data = {}

  if (body.title !== undefined) {
    const title = String(body.title || '').trim()
    if (!title) throw Object.assign(new Error('Title is required'), { status: 400 })
    data.title = title
  }

  // Slug: explicit override wins (fixed up + de-duplicated); otherwise it is
  // generated once on create and left stable on update (SEO-safe deep links).
  // "topics" and "admin" are API routes, so an article can't take those slugs.
  const unreserved = (s) => (RESERVED_SLUGS.has(s) ? `${s}-article` : s)
  if (body.slug !== undefined && String(body.slug).trim()) {
    const desired = unreserved(slugify(String(body.slug)) || 'article')
    data.slug = await generateUniqueJournalSlug(desired, existing?.id || null)
  } else if (!existing) {
    data.slug = await generateUniqueJournalSlug(unreserved(slugify(data.title || '') || 'article'))
  }

  // Type: must come from the managed list. An article keeps a type that has
  // since left the list until someone changes it.
  if (body.tag !== undefined) {
    const tag = String(body.tag || '').trim() || null
    if (tag && tag !== existing?.tag) {
      const topics = await readTopics()
      if (!topics.includes(tag)) throw badRequest(`"${tag}" isn't one of the article types. Choose a type from the list.`)
    }
    data.tag = tag
  }

  // Featured products: replace the whole ordered list when it's supplied.
  if (body.productIds !== undefined) {
    const ids = await readProductIds(body.productIds)
    const create = ids.map((productId, position) => ({ productId, position }))
    data.products = existing ? { deleteMany: {}, create } : { create }
  }
  if (body.excerpt !== undefined) data.excerpt = String(body.excerpt || '').trim() || null
  if (body.authorName !== undefined) data.authorName = String(body.authorName || '').trim() || null
  if (body.metaTitle !== undefined) data.metaTitle = String(body.metaTitle || '').trim() || null
  if (body.metaDescription !== undefined) data.metaDescription = String(body.metaDescription || '').trim() || null
  if (body.featured !== undefined) data.featured = Boolean(body.featured)
  if (body.displayOrder !== undefined) data.displayOrder = toInt(body.displayOrder) ?? 0

  // Body: re-render HTML from Markdown whenever Markdown is supplied.
  if (body.bodyMarkdown !== undefined) {
    const md = String(body.bodyMarkdown || '')
    data.bodyMarkdown = md || null
    data.bodyHtml = md.trim() ? markdownToSafeHtml(md) : null
  }

  // Read time: explicit value wins; otherwise auto-estimate from the Markdown
  // whenever the body itself is being written.
  if (body.readMinutes !== undefined && String(body.readMinutes).trim() !== '') {
    data.readMinutes = toInt(body.readMinutes)
  } else if (body.bodyMarkdown !== undefined) {
    data.readMinutes = estimateReadMinutes(body.bodyMarkdown)
  }

  // Status + publishedAt: publishing for the first time stamps the date; later
  // status changes keep the original publish date for stable "published on".
  if (body.status !== undefined) {
    const status = String(body.status).toUpperCase()
    if (!['DRAFT', 'PUBLISHED', 'ARCHIVED'].includes(status)) {
      throw Object.assign(new Error('Invalid status'), { status: 400 })
    }
    data.status = status
    if (status === 'PUBLISHED' && !existing?.publishedAt) data.publishedAt = new Date()
  }

  return data
}

// ─── POST /api/journal (journal:write) ─────────────────────────────────────
router.post('/', requirePerm('journal', 'write'), async (req, res, next) => {
  try {
    const data = await buildWriteData(req.body, { existing: null })
    if (!data.title) return res.status(400).json({ error: 'Title is required' })
    if (data.status === undefined) data.status = 'DRAFT'
    if (data.status === 'PUBLISHED' && !data.publishedAt) data.publishedAt = new Date()

    const article = await prisma.journalArticle.create({ data, include: FEATURED_INCLUDE })
    await audit(req, {
      action: 'JOURNAL_CREATE',
      entityId: article.id,
      details: { title: article.title, slug: article.slug, status: article.status, tag: article.tag, featuredProducts: article.products.length },
    })
    res.status(201).json(withFeatured(article, { publicView: false }))
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message })
    if (err.code === 'P2002') return res.status(400).json({ error: 'An article with that slug already exists' })
    next(err)
  }
})

// ─── PATCH /api/journal/:id (journal:write) ────────────────────────────────
router.patch('/:id', requirePerm('journal', 'write'), async (req, res, next) => {
  try {
    const existing = await prisma.journalArticle.findUnique({ where: { id: req.params.id } })
    if (!existing) return res.status(404).json({ error: 'Article not found' })

    const data = await buildWriteData(req.body, { existing })
    const article = await prisma.journalArticle.update({ where: { id: req.params.id }, data, include: FEATURED_INCLUDE })
    await audit(req, { action: 'JOURNAL_UPDATE', entityId: article.id, details: { changes: Object.keys(data) } })
    res.json(withFeatured(article, { publicView: false }))
  } catch (err) {
    if (err.status === 400) return res.status(400).json({ error: err.message })
    if (err.code === 'P2002') return res.status(400).json({ error: 'An article with that slug already exists' })
    if (err.code === 'P2025') return res.status(404).json({ error: 'Article not found' })
    next(err)
  }
})

// ─── DELETE /api/journal/:id (journal:delete) — soft archive ───────────────
router.delete('/:id', requirePerm('journal', 'delete'), async (req, res, next) => {
  try {
    await prisma.journalArticle.update({
      where: { id: req.params.id },
      data: { status: 'ARCHIVED' },
    })
    await audit(req, { action: 'JOURNAL_ARCHIVE', entityId: req.params.id, details: null })
    res.status(204).end()
  } catch (err) {
    if (err.code === 'P2025') return res.status(404).json({ error: 'Article not found' })
    next(err)
  }
})

// ─── POST /api/journal/:id/image (journal:write) ───────────────────────────
router.post('/:id/image', requirePerm('journal', 'write'), imageUpload.single('image'), downscaleUploads({ maxDim: 2000, maxBytes: 600 * 1024 }), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'Image file is required' })
    const article = await prisma.journalArticle.update({
      where: { id: req.params.id },
      data: { coverImage: req.file.filename },
    })
    await audit(req, { action: 'JOURNAL_IMAGE_UPLOAD', entityId: article.id, details: { filename: req.file.filename, size: req.file.size } })
    res.json(article)
  } catch (err) {
    if (err.code === 'P2025') return res.status(404).json({ error: 'Article not found' })
    next(err)
  }
})

// ─── DELETE /api/journal/:id/image (journal:write) ─────────────────────────
router.delete('/:id/image', requirePerm('journal', 'write'), async (req, res, next) => {
  try {
    const article = await prisma.journalArticle.update({
      where: { id: req.params.id },
      data: { coverImage: null },
    })
    await audit(req, { action: 'JOURNAL_IMAGE_REMOVE', entityId: article.id, details: null })
    res.json(article)
  } catch (err) {
    if (err.code === 'P2025') return res.status(404).json({ error: 'Article not found' })
    next(err)
  }
})

export { journalPlainText }
export default router

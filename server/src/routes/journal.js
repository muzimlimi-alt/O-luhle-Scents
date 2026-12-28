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
import { requirePerm } from '../middleware/auth.js'
import { generateUniqueJournalSlug, slugify } from '../lib/slug.js'
import { markdownToSafeHtml, journalPlainText, estimateReadMinutes } from '../lib/journalContent.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const journalImageDir = path.join(__dirname, '../../../images/journal')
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

// Light projection for list views — never ships the (potentially large) body.
const LIST_SELECT = {
  id: true, title: true, slug: true, tag: true, excerpt: true,
  coverImage: true, authorName: true, readMinutes: true,
  status: true, featured: true, displayOrder: true,
  publishedAt: true, updatedAt: true, createdAt: true,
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
// Public sees PUBLISHED only; admin (Authorization header present) sees all.
router.get('/', async (req, res, next) => {
  try {
    const isAdmin = !!req.headers.authorization
    const articles = await prisma.journalArticle.findMany({
      where: isAdmin ? {} : { status: 'PUBLISHED' },
      orderBy: LIST_ORDER,
      take: 200,
      select: LIST_SELECT,
    })
    res.json(articles)
  } catch (err) {
    next(err)
  }
})

// ─── GET /api/journal/:slugOrId ────────────────────────────────────────────
// Full article incl. rendered body. Public → PUBLISHED only (404 otherwise);
// admin → any status, so drafts can be previewed from the dashboard.
router.get('/:slugOrId', async (req, res, next) => {
  try {
    const { slugOrId } = req.params
    const where = UUID_RE.test(slugOrId) ? { id: slugOrId } : { slug: slugOrId }
    const article = await prisma.journalArticle.findUnique({ where })
    if (!article) return res.status(404).json({ error: 'Article not found' })

    const isAdmin = !!req.headers.authorization
    if (!isAdmin && article.status !== 'PUBLISHED') {
      return res.status(404).json({ error: 'Article not found' })
    }
    res.json(article)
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
  if (body.slug !== undefined && String(body.slug).trim()) {
    const desired = slugify(String(body.slug)) || 'article'
    data.slug = await generateUniqueJournalSlug(desired, existing?.id || null)
  } else if (!existing) {
    data.slug = await generateUniqueJournalSlug(data.title || 'article')
  }

  if (body.tag !== undefined) data.tag = String(body.tag || '').trim() || null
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

    const article = await prisma.journalArticle.create({ data })
    await audit(req, { action: 'JOURNAL_CREATE', entityId: article.id, details: { title: article.title, slug: article.slug, status: article.status } })
    res.status(201).json(article)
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
    const article = await prisma.journalArticle.update({ where: { id: req.params.id }, data })
    await audit(req, { action: 'JOURNAL_UPDATE', entityId: article.id, details: { changes: Object.keys(data) } })
    res.json(article)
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
router.post('/:id/image', requirePerm('journal', 'write'), imageUpload.single('image'), async (req, res, next) => {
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

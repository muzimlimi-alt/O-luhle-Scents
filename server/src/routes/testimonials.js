import { Router } from 'express'
import multer from 'multer'
import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'
import prisma from '../lib/prisma.js'
import { downscaleUploads } from '../lib/imageDownscale.js'
import { requireAdmin, optionalCustomer } from '../middleware/auth.js'
import { checkReview } from '../lib/reviewService.js'
import { recordConsent } from '../lib/consentService.js'
import { matchesFileSignature } from '../lib/fileSignature.js'
import { testimonialLimiter } from '../middleware/rateLimit.js'
import { storedUploadName } from '../lib/uploadNames.js'

import { dataDir } from '../lib/paths.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const uploadDir = dataDir('images/testimonials')
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true })

const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp']

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => cb(null, storedUploadName(file.originalname))
})

const upload = multer({
  storage,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (!ALLOWED_MIME_TYPES.includes(file.mimetype)) return cb(new Error('Only JPG, PNG, or WEBP images are allowed'))
    cb(null, true)
  }
})

// Runs after multer has saved the file — mirrors lib/eftUpload.js's validateUploadedProof.
// multer's fileFilter alone trusts the client-reported mimetype, which is spoofable.
async function validateUploadedPhoto(req, res, next) {
  if (!req.file) return next() // photo is optional
  if (!matchesFileSignature(req.file.path, req.file.mimetype)) {
    fs.unlink(req.file.path, () => {})
    return res.status(400).json({ error: 'File content does not match its declared type' })
  }
  next()
}

const router = Router()

// Most product ratings one testimonial can carry.
const MAX_REVIEWS_PER_TESTIMONIAL = 10

// The optional `reviews` form field: a JSON array of
// { orderItemId, rating, title? }. Returns { list } or { error }.
function parseReviewList(raw) {
  if (raw === undefined || raw === '') return { list: [] }
  let list
  try { list = JSON.parse(raw) } catch { return { error: 'Product ratings were not readable' } }
  if (!Array.isArray(list)) return { error: 'Product ratings were not readable' }
  if (list.length > MAX_REVIEWS_PER_TESTIMONIAL) {
    return { error: `You can rate up to ${MAX_REVIEWS_PER_TESTIMONIAL} products at a time` }
  }
  return { list }
}

/* ── Public ──────────────────────────────────────────────────────────── */

// GET /api/testimonials — approved only, for the storefront spotlight
router.get('/', async (req, res, next) => {
  try {
    const testimonials = await prisma.testimonial.findMany({
      where: { status: 'approved' },
      orderBy: [{ displayOrder: 'asc' }, { createdAt: 'desc' }],
      // Public endpoint: never send the linked customer id or moderation fields.
      select: { id: true, name: true, designation: true, quote: true, imagePath: true, displayOrder: true, createdAt: true },
    })
    res.json(testimonials)
  } catch (err) { next(err) }
})

// POST /api/testimonials — public submission, always starts pending.
// A signed-in customer can also rate products they've received (`reviews`):
// those become verified product reviews linked to this testimonial, all saved
// together or not at all.
router.post('/', testimonialLimiter, upload.single('photo'), validateUploadedPhoto, downscaleUploads({ maxDim: 800, maxBytes: 200 * 1024 }), optionalCustomer, async (req, res, next) => {
  const discardPhoto = () => { if (req.file) fs.unlink(req.file.path, () => {}) }
  try {
    const { name, designation, quote } = req.body
    if (!name || !quote) {
      discardPhoto()
      return res.status(400).json({ error: 'Name and testimonial text are required' })
    }

    const parsed = parseReviewList(req.body.reviews)
    if (parsed.error) { discardPhoto(); return res.status(400).json({ error: parsed.error }) }
    if (parsed.list.length && !req.customerId) {
      discardPhoto()
      return res.status(401).json({ error: 'Sign in to rate the products you bought' })
    }

    const reviews = []
    const productIds = new Set()
    for (const input of parsed.list) {
      const checked = await checkReview(req.customerId, { orderItemId: input?.orderItemId, rating: input?.rating, title: input?.title })
      if (checked.error) { discardPhoto(); return res.status(checked.status).json({ error: checked.error }) }
      if (productIds.has(checked.data.productId)) {
        discardPhoto()
        return res.status(400).json({ error: 'Each product can only be rated once' })
      }
      productIds.add(checked.data.productId)
      reviews.push(checked.data)
    }

    const testimonial = await prisma.$transaction(async (tx) => {
      const created = await tx.testimonial.create({
        data: {
          name: name.trim(),
          designation: designation?.trim() || null,
          quote: quote.trim(),
          imagePath: req.file ? `images/testimonials/${req.file.filename}` : null,
          status: 'pending',
          submittedBy: 'visitor',
          customerId: req.customerId || null,
        }
      })
      for (const review of reviews) {
        await tx.productReview.create({ data: { ...review, testimonialId: created.id } })
      }
      return created
    })

    // The form's required "may be displayed publicly" tick. Only a signed-in
    // customer can be tied to a consent record (visitors give no email).
    if (req.customerId) {
      recordConsent({
        customerId: req.customerId, purpose: 'testimonial_display', granted: true, method: 'testimonial_form',
        ipAddress: req.ip, userAgent: req.headers['user-agent'],
      }).catch((err) => console.error('Testimonial consent record failed:', err.message))
    }

    const rated = reviews.length
    const message = rated
      ? `Thank you! Your testimonial and ${rated} product review${rated === 1 ? '' : 's'} have been submitted for review.`
      : 'Thank you! Your testimonial has been submitted for review.'
    res.json({ success: true, message, id: testimonial.id, reviews: rated })
  } catch (err) {
    discardPhoto()
    if (err.code === 'P2002') return res.status(409).json({ error: "You've already reviewed one of these items" })
    next(err)
  }
})

/* ── Admin ───────────────────────────────────────────────────────────── */

// GET /api/testimonials/admin?status=pending — every status, for the moderation queue
router.get('/admin', requireAdmin, async (req, res, next) => {
  try {
    const { status } = req.query
    const testimonials = await prisma.testimonial.findMany({
      where: status ? { status } : undefined,
      orderBy: [{ displayOrder: 'asc' }, { createdAt: 'desc' }],
      take: 200,
      include: {
        customer: { select: { id: true, name: true, email: true } },
        reviews: {
          select: { id: true, rating: true, status: true, product: { select: { name: true } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    })
    res.json(testimonials)
  } catch (err) { next(err) }
})

// POST /api/testimonials/admin — admin-authored, skips the review queue
router.post('/admin', requireAdmin, upload.single('photo'), validateUploadedPhoto, downscaleUploads({ maxDim: 800, maxBytes: 200 * 1024 }), async (req, res, next) => {
  try {
    const { name, designation, quote, displayOrder } = req.body
    if (!name || !quote) {
      if (req.file) fs.unlink(req.file.path, () => {})
      return res.status(400).json({ error: 'Name and testimonial text are required' })
    }
    const testimonial = await prisma.testimonial.create({
      data: {
        name: name.trim(),
        designation: designation?.trim() || null,
        quote: quote.trim(),
        imagePath: req.file ? `images/testimonials/${req.file.filename}` : null,
        displayOrder: displayOrder ? Number(displayOrder) : 0,
        status: 'approved',
        submittedBy: 'admin'
      }
    })
    await prisma.auditLog.create({
      data: { adminUserId: req.adminId, action: 'CREATE_TESTIMONIAL', entity: 'Testimonial', entityId: testimonial.id, details: testimonial }
    })
    res.json({ success: true, id: testimonial.id })
  } catch (err) { next(err) }
})

// PUT /api/testimonials/admin/:id — edit AND moderate (a status-only body = approve/reject/retract)
router.put('/admin/:id', requireAdmin, upload.single('photo'), validateUploadedPhoto, downscaleUploads({ maxDim: 800, maxBytes: 200 * 1024 }), async (req, res, next) => {
  try {
    const existing = await prisma.testimonial.findUnique({ where: { id: req.params.id } })
    if (!existing) return res.status(404).json({ error: 'Testimonial not found' })

    const { name, designation, quote, displayOrder, status, clearImage } = req.body
    const VALID_STATUSES = ['pending', 'approved', 'rejected']
    if (status !== undefined && !VALID_STATUSES.includes(status)) {
      return res.status(400).json({ error: `status must be one of: ${VALID_STATUSES.join(', ')}` })
    }
    const data = {}
    if (name !== undefined) data.name = name.trim()
    if (designation !== undefined) data.designation = designation.trim() || null
    if (quote !== undefined) data.quote = quote.trim()
    if (displayOrder !== undefined) data.displayOrder = Number(displayOrder)
    if (status !== undefined) data.status = status
    if (clearImage === 'true' || clearImage === true) data.imagePath = null
    else if (req.file) data.imagePath = `images/testimonials/${req.file.filename}`

    const updated = await prisma.testimonial.update({ where: { id: req.params.id }, data })
    await prisma.auditLog.create({
      data: { adminUserId: req.adminId, action: 'UPDATE_TESTIMONIAL', entity: 'Testimonial', entityId: updated.id, details: { before: existing, after: updated } }
    })
    res.json({ success: true, testimonial: updated })
  } catch (err) { next(err) }
})

// DELETE /api/testimonials/admin/:id
router.delete('/admin/:id', requireAdmin, async (req, res, next) => {
  try {
    const existing = await prisma.testimonial.findUnique({ where: { id: req.params.id } })
    if (!existing) return res.status(404).json({ error: 'Testimonial not found' })
    await prisma.testimonial.delete({ where: { id: req.params.id } })
    await prisma.auditLog.create({
      data: { adminUserId: req.adminId, action: 'DELETE_TESTIMONIAL', entity: 'Testimonial', entityId: req.params.id, details: existing }
    })
    res.json({ success: true })
  } catch (err) { next(err) }
})

export default router

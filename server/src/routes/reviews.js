// Product Reviews — verified-purchase reviews with admin moderation.
//
// Public:  GET /product/:productId   → approved reviews for a product
//          GET /product/:productId/summary → rating summary (avg, count)
// Customer: GET /reviewable         → delivered products not yet reviewed
//           POST /                   → submit a review (must have delivered order),
//                                      optionally also as a homepage testimonial
// Admin:   GET /                     → list all reviews (filterable by status)
//          PATCH /:id/moderate       → approve / reject
//          DELETE /:id               → remove

import { Router } from 'express'
import prisma from '../lib/prisma.js'
import { requirePerm, requireCustomer, getAdminFromRequest } from '../middleware/auth.js'
import { findReviewableProducts, checkReview } from '../lib/reviewService.js'
import { recordConsent } from '../lib/consentService.js'

const router = Router()

// Shortest review text worth featuring as a testimonial (the testimonial
// form itself asks for "at least a few words").
const MIN_TESTIMONIAL_LENGTH = 10

async function audit(action, adminId, targetId, before, after) {
  try {
    await prisma.auditLog.create({
      data: {
        action,
        entity: 'ProductReview',
        entityId: targetId || null,
        adminUserId: adminId || null,
        details: {
          ...(before ? { before: JSON.parse(JSON.stringify(before)) } : {}),
          ...(after ? { after: JSON.parse(JSON.stringify(after)) } : {}),
        },
      },
    })
  } catch (err) {
    console.error('Review audit log failed:', err.message)
  }
}

// ── Public: reviews for a product ────────────────────────────────────────────
router.get('/product/:productId', async (req, res) => {
  try {
    const reviews = await prisma.productReview.findMany({
      where: { productId: req.params.productId, status: 'approved' },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        rating: true,
        title: true,
        body: true,
        createdAt: true,
        customer: { select: { name: true } },
      },
    })
    res.json(reviews)
  } catch (err) {
    console.error('Error fetching reviews:', err)
    res.status(500).json({ error: 'Failed to fetch reviews' })
  }
})

// ── Public: rating summary for a product ─────────────────────────────────────
router.get('/product/:productId/summary', async (req, res) => {
  try {
    const agg = await prisma.productReview.aggregate({
      where: { productId: req.params.productId, status: 'approved' },
      _avg: { rating: true },
      _count: { rating: true },
    })
    const distribution = await prisma.productReview.groupBy({
      by: ['rating'],
      where: { productId: req.params.productId, status: 'approved' },
      _count: true,
    })
    const dist = {}
    for (let i = 1; i <= 5; i++) dist[i] = 0
    distribution.forEach(r => { dist[r.rating] = r._count })

    res.json({
      average: agg._avg.rating ? Math.round(agg._avg.rating * 10) / 10 : null,
      count: agg._count.rating,
      distribution: dist,
    })
  } catch (err) {
    console.error('Error fetching review summary:', err)
    res.status(500).json({ error: 'Failed to fetch summary' })
  }
})

// ── Customer: products they can review ───────────────────────────────────────
// Delivered, not yet reviewed, one entry per product. ?productId= narrows it to
// one product (the product page's form).
router.get('/reviewable', requireCustomer, async (req, res) => {
  try {
    const products = await findReviewableProducts(req.customerId, {
      productId: req.query.productId ? String(req.query.productId) : undefined,
    })
    res.json(products)
  } catch (err) {
    console.error('Error listing reviewable products:', err)
    res.status(500).json({ error: 'Failed to load your purchases' })
  }
})

// ── Customer: submit a review ────────────────────────────────────────────────
// shareAsTestimonial: true also files the review text as a (pending) homepage
// testimonial in the customer's name, linked to the review. Ticking it is the
// customer's consent to that, so it is recorded in the consent ledger.
router.post('/', requireCustomer, async (req, res) => {
  try {
    const checked = await checkReview(req.customerId, req.body)
    if (checked.error) return res.status(checked.status).json({ error: checked.error })

    const share = req.body.shareAsTestimonial === true
    if (share && (checked.data.body || '').length < MIN_TESTIMONIAL_LENGTH) {
      return res.status(400).json({ error: 'Write a few words in your review to share it as a testimonial' })
    }

    const review = await prisma.$transaction(async (tx) => {
      let testimonialId = null
      if (share) {
        const customer = await tx.customer.findUnique({ where: { id: req.customerId }, select: { name: true } })
        const testimonial = await tx.testimonial.create({
          data: {
            name: (customer?.name || 'TOCA Customer').slice(0, 120),
            designation: 'Verified Customer',
            quote: checked.data.body,
            status: 'pending',
            submittedBy: 'visitor',
            customerId: req.customerId,
          },
        })
        testimonialId = testimonial.id
      }
      return tx.productReview.create({ data: { ...checked.data, testimonialId } })
    })

    if (share) {
      recordConsent({
        customerId: req.customerId, purpose: 'testimonial_display', granted: true, method: 'testimonial_form',
        ipAddress: req.ip, userAgent: req.headers['user-agent'],
      }).catch((err) => console.error('Testimonial consent record failed:', err.message))
    }
    res.status(201).json(review)
  } catch (err) {
    if (err.code === 'P2002') return res.status(409).json({ error: 'You already reviewed this item' })
    console.error('Error creating review:', err)
    res.status(500).json({ error: 'Failed to submit review' })
  }
})

// ── Admin: list reviews ──────────────────────────────────────────────────────
router.get('/', requirePerm('reviews', 'read'), async (req, res) => {
  try {
    const { status, productId } = req.query
    const pageNum = Math.max(1, parseInt(req.query.page) || 1)
    const limitNum = Math.min(200, Math.max(1, parseInt(req.query.limit) || 50))
    const where = {}
    if (status) where.status = status
    if (productId) where.productId = productId

    const [reviews, total] = await Promise.all([
      prisma.productReview.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (pageNum - 1) * limitNum,
        take: limitNum,
        include: {
          product: { select: { id: true, name: true, primaryImage: true } },
          customer: { select: { id: true, name: true, email: true } },
          testimonial: { select: { id: true, status: true } },
        },
      }),
      prisma.productReview.count({ where }),
    ])
    res.json({ reviews, total, page: pageNum, limit: limitNum })
  } catch (err) {
    console.error('Error listing reviews:', err)
    res.status(500).json({ error: 'Failed to list reviews' })
  }
})

// ── Admin: moderate (approve/reject) ─────────────────────────────────────────
router.patch('/:id/moderate', requirePerm('reviews', 'write'), async (req, res) => {
  try {
    const admin = await getAdminFromRequest(req)
    const { status } = req.body
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'Status must be approved or rejected' })
    }

    const before = await prisma.productReview.findUnique({ where: { id: req.params.id } })
    if (!before) return res.status(404).json({ error: 'Review not found' })

    const review = await prisma.productReview.update({
      where: { id: req.params.id },
      data: {
        status,
        moderatedBy: admin?.id || null,
        moderatedAt: new Date(),
      },
    })
    await audit(`review_${status}`, admin?.id, review.id, before, review)
    res.json(review)
  } catch (err) {
    console.error('Error moderating review:', err)
    res.status(500).json({ error: 'Failed to moderate review' })
  }
})

// ── Admin: delete review ─────────────────────────────────────────────────────
router.delete('/:id', requirePerm('reviews', 'delete'), async (req, res) => {
  try {
    const admin = await getAdminFromRequest(req)
    const before = await prisma.productReview.findUnique({ where: { id: req.params.id } })
    if (!before) return res.status(404).json({ error: 'Review not found' })

    await prisma.productReview.delete({ where: { id: req.params.id } })
    await audit('review_deleted', admin?.id, req.params.id, before, null)
    res.json({ success: true })
  } catch (err) {
    console.error('Error deleting review:', err)
    res.status(500).json({ error: 'Failed to delete review' })
  }
})

export default router

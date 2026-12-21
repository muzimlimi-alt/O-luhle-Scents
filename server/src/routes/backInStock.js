import { Router } from 'express'
import prisma from '../lib/prisma.js'
import jwt from 'jsonwebtoken'

const router = Router()

// Best-effort: extract customer ID from JWT if present, never reject
function getCustomerId(req) {
  try {
    const header = req.headers.authorization
    if (!header?.startsWith('Bearer ')) return null
    const decoded = jwt.verify(header.slice(7), process.env.JWT_SECRET, { algorithms: ['HS256'] })
    return decoded.type === 'customer' ? decoded.id : null
  } catch { return null }
}

// POST /api/back-in-stock — subscribe to restock alert
router.post('/', async (req, res, next) => {
  try {
    const { email, productId, variantId } = req.body
    if (!email || !productId || !variantId) {
      return res.status(400).json({ error: 'email, productId and variantId are required' })
    }

    // Validate email format
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Invalid email address' })
    }

    // Verify variant exists
    const variant = await prisma.productVariant.findUnique({
      where: { id: variantId },
      include: { inventory: true, product: true }
    })
    if (!variant || variant.productId !== productId) {
      return res.status(404).json({ error: 'Variant not found' })
    }

    // Check if variant is actually out of stock
    const stock = variant.inventory?.quantity || 0
    if (stock > 0) {
      return res.status(400).json({ error: 'This item is currently in stock' })
    }

    // Upsert — reactivate if previously cancelled/notified
    const alert = await prisma.backInStockAlert.upsert({
      where: { email_variantId: { email, variantId } },
      create: {
        email,
        productId,
        variantId,
        customerId: getCustomerId(req),
        status: 'active'
      },
      update: {
        status: 'active',
        notifiedAt: null,
        customerId: getCustomerId(req) || undefined
      }
    })

    res.json({ success: true, id: alert.id })
  } catch (err) {
    next(err)
  }
})

// DELETE /api/back-in-stock/:id — cancel an alert
router.delete('/:id', async (req, res, next) => {
  try {
    await prisma.backInStockAlert.update({
      where: { id: req.params.id },
      data: { status: 'cancelled' }
    })
    res.json({ success: true })
  } catch (err) {
    next(err)
  }
})

export default router

import { Router } from 'express'
import prisma from '../lib/prisma.js'
import { requireCustomer } from '../middleware/auth.js'

const router = Router()

// GET /api/scent-profile — get current customer's scent profile
router.get('/', requireCustomer, async (req, res, next) => {
  try {
    const profile = await prisma.scentProfile.findUnique({
      where: { customerId: req.user.id }
    })
    if (!profile) {
      return res.json(null)
    }
    res.json({
      id: profile.id,
      preferences: JSON.parse(profile.preferences),
      quizAnswers: profile.quizAnswers ? JSON.parse(profile.quizAnswers) : null,
      updatedAt: profile.updatedAt
    })
  } catch (err) {
    next(err)
  }
})

// PUT /api/scent-profile — save or update scent profile
router.put('/', requireCustomer, async (req, res, next) => {
  try {
    const { preferences, quizAnswers } = req.body
    if (!preferences) {
      return res.status(400).json({ error: 'preferences object is required' })
    }

    const profile = await prisma.scentProfile.upsert({
      where: { customerId: req.user.id },
      create: {
        customerId: req.user.id,
        preferences: JSON.stringify(preferences),
        quizAnswers: quizAnswers ? JSON.stringify(quizAnswers) : null
      },
      update: {
        preferences: JSON.stringify(preferences),
        quizAnswers: quizAnswers ? JSON.stringify(quizAnswers) : undefined
      }
    })

    res.json({
      id: profile.id,
      preferences: JSON.parse(profile.preferences),
      updatedAt: profile.updatedAt
    })
  } catch (err) {
    next(err)
  }
})

// DELETE /api/scent-profile — clear scent profile
router.delete('/', requireCustomer, async (req, res, next) => {
  try {
    await prisma.scentProfile.deleteMany({
      where: { customerId: req.user.id }
    })
    res.json({ success: true })
  } catch (err) {
    next(err)
  }
})

export default router

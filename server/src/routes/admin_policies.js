import { Router } from 'express'
import prisma from '../lib/prisma.js'
import { requirePerm } from '../middleware/auth.js'
import {
  sanitizeLegacyContent,
  validateAndSanitizeSectionTree,
  renderSectionsToHtml,
  tryParseSections,
} from '../lib/policy-sections.js'

const router = Router()

// Centralised writer that resolves the two input shapes (structured sections
// vs. legacy flat HTML) into the three persisted fields: content (render for
// the storefront), sectionsJson (source of truth when present), and
// schemaVersion. The structured path renders HTML on the server so public
// consumers never see unsanitized input. The legacy path still sanitizes.
function derivePolicyPayload(body) {
  const parsed = tryParseSections(body.sectionsJson)
  if (parsed !== null) {
    const clean = validateAndSanitizeSectionTree(parsed)
    return {
      content: renderSectionsToHtml(clean),
      sectionsJson: JSON.stringify(clean),
      schemaVersion: 1,
    }
  }
  if (body.content != null) {
    return {
      content: sanitizeLegacyContent(body.content),
      sectionsJson: null,
      schemaVersion: 1,
    }
  }
  return null
}

router.get('/', requirePerm('policies', 'read'), async (_req, res, next) => {
  try {
    const policies = await prisma.legalPolicy.findMany({
      orderBy: { title: 'asc' },
      include: {
        _count: { select: { versions: true } },
      },
    })
    res.json(policies)
  } catch (err) {
    next(err)
  }
})

router.get('/:id', requirePerm('policies', 'read'), async (req, res, next) => {
  try {
    const policy = await prisma.legalPolicy.findUnique({
      where: { id: req.params.id },
      include: {
        versions: {
          orderBy: { version: 'desc' },
          take: 20,
        },
      },
    })
    if (!policy) return res.status(404).json({ error: 'Policy not found' })
    res.json(policy)
  } catch (err) {
    next(err)
  }
})

router.post('/', requirePerm('policies', 'write'), async (req, res, next) => {
  try {
    const { title, slug, summary, effectiveDate, metaTitle, metaDescription } = req.body
    if (!title || !slug) {
      return res.status(400).json({ error: 'title and slug are required' })
    }
    const derived = derivePolicyPayload(req.body)
    if (!derived) {
      return res.status(400).json({ error: 'content or sectionsJson is required' })
    }
    if (effectiveDate && Number.isNaN(new Date(effectiveDate).getTime())) {
      return res.status(400).json({ error: 'effectiveDate is not a valid date' })
    }
    const existing = await prisma.legalPolicy.findUnique({ where: { slug } })
    if (existing) return res.status(409).json({ error: 'A policy with this slug already exists' })

    const policy = await prisma.$transaction(async (tx) => {
      const created = await tx.legalPolicy.create({
        data: {
          title,
          slug: slug.toLowerCase().replace(/[^a-z0-9-]/g, ''),
          content: derived.content,
          sectionsJson: derived.sectionsJson,
          schemaVersion: derived.schemaVersion,
          summary: summary || null,
          effectiveDate: effectiveDate ? new Date(effectiveDate) : null,
          metaTitle: metaTitle || null,
          metaDescription: metaDescription || null,
          createdById: req.adminId,
          updatedById: req.adminId,
        },
      })
      await tx.legalPolicyVersion.create({
        data: {
          policyId: created.id,
          version: 1,
          title: created.title,
          content: created.content,
          sectionsJson: created.sectionsJson,
          schemaVersion: created.schemaVersion,
          status: created.status,
          changeNotes: 'Initial draft',
          createdById: req.adminId,
        },
      })
      await tx.auditLog.create({
        data: {
          adminUserId: req.adminId,
          action: 'CREATE',
          entity: 'LegalPolicy',
          entityId: created.id,
          details: { title, slug: created.slug },
        },
      })
      return created
    })

    res.status(201).json(policy)
  } catch (err) {
    if (err?.status === 400) return res.status(400).json({ error: err.message })
    next(err)
  }
})

router.put('/:id', requirePerm('policies', 'write'), async (req, res, next) => {
  try {
    const existing = await prisma.legalPolicy.findUnique({ where: { id: req.params.id } })
    if (!existing) return res.status(404).json({ error: 'Policy not found' })

    const { title, summary, effectiveDate, metaTitle, metaDescription, changeNotes } = req.body
    if (effectiveDate && Number.isNaN(new Date(effectiveDate).getTime())) {
      return res.status(400).json({ error: 'effectiveDate is not a valid date' })
    }
    const derived = derivePolicyPayload(req.body)
    const newVersion = existing.version + 1

    const policy = await prisma.$transaction(async (tx) => {
      const updated = await tx.legalPolicy.update({
        where: { id: req.params.id },
        data: {
          title: title || existing.title,
          content: derived ? derived.content : existing.content,
          sectionsJson: derived ? derived.sectionsJson : existing.sectionsJson,
          schemaVersion: derived ? derived.schemaVersion : existing.schemaVersion,
          summary: summary !== undefined ? summary : existing.summary,
          effectiveDate: effectiveDate !== undefined ? (effectiveDate ? new Date(effectiveDate) : null) : existing.effectiveDate,
          metaTitle: metaTitle !== undefined ? metaTitle : existing.metaTitle,
          metaDescription: metaDescription !== undefined ? metaDescription : existing.metaDescription,
          version: newVersion,
          updatedById: req.adminId,
        },
      })
      await tx.legalPolicyVersion.create({
        data: {
          policyId: updated.id,
          version: newVersion,
          title: updated.title,
          content: updated.content,
          sectionsJson: updated.sectionsJson,
          schemaVersion: updated.schemaVersion,
          status: updated.status,
          changeNotes: changeNotes || null,
          createdById: req.adminId,
        },
      })
      await tx.auditLog.create({
        data: {
          adminUserId: req.adminId,
          action: 'UPDATE',
          entity: 'LegalPolicy',
          entityId: updated.id,
          details: { version: newVersion, changeNotes },
        },
      })
      return updated
    })

    res.json(policy)
  } catch (err) {
    if (err?.status === 400) return res.status(400).json({ error: err.message })
    next(err)
  }
})

router.put('/:id/status', requirePerm('policies', 'write'), async (req, res, next) => {
  try {
    const { status } = req.body
    const valid = ['DRAFT', 'PENDING_REVIEW', 'APPROVED', 'PUBLISHED', 'ARCHIVED']
    if (!valid.includes(status)) {
      return res.status(400).json({ error: `Invalid status. Must be one of: ${valid.join(', ')}` })
    }

    const existing = await prisma.legalPolicy.findUnique({ where: { id: req.params.id } })
    if (!existing) return res.status(404).json({ error: 'Policy not found' })

    const data = { status, updatedById: req.adminId }
    if (status === 'PUBLISHED' && !existing.publishedAt) {
      data.publishedAt = new Date()
    }

    const policy = await prisma.$transaction(async (tx) => {
      const updated = await tx.legalPolicy.update({
        where: { id: req.params.id },
        data,
      })
      await tx.auditLog.create({
        data: {
          adminUserId: req.adminId,
          action: 'STATUS_CHANGE',
          entity: 'LegalPolicy',
          entityId: updated.id,
          details: { from: existing.status, to: status },
        },
      })
      return updated
    })

    res.json(policy)
  } catch (err) {
    next(err)
  }
})

router.get('/:id/versions', requirePerm('policies', 'read'), async (req, res, next) => {
  try {
    const versions = await prisma.legalPolicyVersion.findMany({
      where: { policyId: req.params.id },
      orderBy: { version: 'desc' },
    })
    res.json(versions)
  } catch (err) {
    next(err)
  }
})

router.get('/:id/versions/:versionId', requirePerm('policies', 'read'), async (req, res, next) => {
  try {
    const version = await prisma.legalPolicyVersion.findUnique({
      where: { id: req.params.versionId },
    })
    if (!version || version.policyId !== req.params.id) {
      return res.status(404).json({ error: 'Version not found' })
    }
    res.json(version)
  } catch (err) {
    next(err)
  }
})

router.post('/:id/restore/:versionId', requirePerm('policies', 'write'), async (req, res, next) => {
  try {
    const version = await prisma.legalPolicyVersion.findUnique({
      where: { id: req.params.versionId },
    })
    if (!version || version.policyId !== req.params.id) {
      return res.status(404).json({ error: 'Version not found' })
    }

    const existing = await prisma.legalPolicy.findUnique({ where: { id: req.params.id } })
    const newVersion = existing.version + 1

    const policy = await prisma.$transaction(async (tx) => {
      const updated = await tx.legalPolicy.update({
        where: { id: req.params.id },
        data: {
          title: version.title,
          content: version.content,
          sectionsJson: version.sectionsJson,
          schemaVersion: version.schemaVersion,
          version: newVersion,
          updatedById: req.adminId,
        },
      })
      await tx.legalPolicyVersion.create({
        data: {
          policyId: updated.id,
          version: newVersion,
          title: version.title,
          content: version.content,
          sectionsJson: version.sectionsJson,
          schemaVersion: version.schemaVersion,
          status: updated.status,
          changeNotes: `Restored from version ${version.version}`,
          createdById: req.adminId,
        },
      })
      await tx.auditLog.create({
        data: {
          adminUserId: req.adminId,
          action: 'RESTORE',
          entity: 'LegalPolicy',
          entityId: updated.id,
          details: { restoredFromVersion: version.version, newVersion },
        },
      })
      return updated
    })

    res.json(policy)
  } catch (err) {
    next(err)
  }
})

router.delete('/:id', requirePerm('policies', 'delete'), async (req, res, next) => {
  try {
    const existing = await prisma.legalPolicy.findUnique({ where: { id: req.params.id } })
    if (!existing) return res.status(404).json({ error: 'Policy not found' })

    await prisma.$transaction(async (tx) => {
      await tx.legalPolicy.delete({ where: { id: req.params.id } })
      await tx.auditLog.create({
        data: {
          adminUserId: req.adminId,
          action: 'DELETE',
          entity: 'LegalPolicy',
          entityId: req.params.id,
          details: { title: existing.title, slug: existing.slug },
        },
      })
    })

    res.json({ success: true })
  } catch (err) {
    next(err)
  }
})

export default router

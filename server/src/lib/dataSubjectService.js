import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import prisma from './prisma.js'

const SITE_ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..')

// POPIA §23 access/portability export — everything this platform holds about
// one customer, in one machine-readable document. Deliberately excludes other
// people's data even where a relation touches it (e.g. an order's courier
// name is business data, not personal information, so it's kept). Their own
// product reviews and any testimonials they submitted while signed in are
// included; anonymous testimonials can't be tied to anyone and aren't.
export async function exportCustomerData(customerId) {
  const customer = await prisma.customer.findUniqueOrThrow({
    where: { id: customerId },
    include: {
      addresses: true,
      orders: {
        include: {
          items: true,
          payments: { select: { id: true, paymentMethod: true, paymentStatus: true, amount: true, verifiedAt: true, createdAt: true } },
        },
      },
      quotes: true,
      consentRecords: { orderBy: { createdAt: 'desc' } },
      dataSubjectRequests: { orderBy: { requestedAt: 'desc' } },
      reviews: {
        select: { rating: true, title: true, body: true, status: true, createdAt: true, product: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
      },
      testimonials: {
        select: { name: true, designation: true, quote: true, imagePath: true, status: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      },
    },
  })

  return {
    exportedAt: new Date().toISOString(),
    profile: { id: customer.id, name: customer.name, email: customer.email, phone: customer.phone, createdAt: customer.createdAt },
    addresses: customer.addresses,
    orders: customer.orders.map((o) => ({
      orderNumber: o.orderNumber,
      status: o.status,
      paymentStatus: o.paymentStatus,
      totalAmount: o.totalAmount,
      createdAt: o.createdAt,
      items: o.items,
      payments: o.payments,
    })),
    quotes: customer.quotes,
    consentHistory: customer.consentRecords,
    dataSubjectRequests: customer.dataSubjectRequests,
    productReviews: customer.reviews.map(({ product, ...r }) => ({ product: product?.name || null, ...r })),
    testimonials: customer.testimonials,
  }
}

// Placeholder values a deleted/anonymised customer's identifying fields get
// overwritten with. Orders/addresses are kept intact (legally required
// financial record-keeping — see the audit's F5) but no longer point to a
// real, contactable person. login is disabled by clearing passwordHash.
export async function anonymizeCustomer(customerId, { adminId } = {}) {
  const anonymizedEmail = `deleted-${customerId}@anonymised.toca.local`
  const removedPhotos = []

  const result = await prisma.$transaction(async (tx) => {
    const customer = await tx.customer.update({
      where: { id: customerId },
      data: {
        name: 'Deleted Customer',
        email: anonymizedEmail,
        phone: null,
        passwordHash: null,
        passwordResetToken: null,
        passwordResetExpiresAt: null,
        anonymizedAt: new Date(),
      },
    })

    await tx.address.updateMany({
      where: { customerId },
      data: { street: 'Redacted', city: null, province: null, postalCode: null },
    })

    // Testimonials carry the person's name, words and photo and exist only for
    // display, so they go entirely (their reviews stay, now credited to
    // "Deleted Customer"). Photo files are removed once the transaction commits.
    const testimonials = await tx.testimonial.findMany({ where: { customerId }, select: { imagePath: true } })
    await tx.testimonial.deleteMany({ where: { customerId } })
    removedPhotos.push(...testimonials.map((t) => t.imagePath).filter(Boolean))

    await tx.auditLog.create({
      data: {
        adminUserId: adminId || null,
        action: 'ANONYMIZE_CUSTOMER',
        entity: 'Customer',
        entityId: customerId,
        details: { reason: 'POPIA deletion request fulfilled' },
      },
    })

    return customer
  })

  for (const imagePath of removedPhotos) {
    // imagePath is stored relative to the site root, e.g. images/testimonials/x.jpg
    fs.unlink(path.join(SITE_ROOT, imagePath), () => {})
  }
  return result
}

const AUTO_RESOLVED_TYPES = new Set(['access', 'portability', 'objection'])

export async function createDataSubjectRequest({ customerId, type, details }) {
  const request = await prisma.dataSubjectRequest.create({
    data: { customerId, type, details, status: AUTO_RESOLVED_TYPES.has(type) ? 'completed' : 'submitted', resolvedAt: AUTO_RESOLVED_TYPES.has(type) ? new Date() : null },
  })

  if (type === 'objection') {
    // Objecting to marketing is a direct, low-risk right — apply it immediately
    // rather than making the customer wait in an admin queue for something
    // they're entitled to have happen right away.
    const { recordConsent } = await import('./consentService.js')
    await recordConsent({ customerId, purpose: 'marketing_email', granted: false, method: 'account_settings' })
  }

  return request
}

export async function resolveDataSubjectRequest(requestId, { status, resolutionNotes, adminId }) {
  const request = await prisma.dataSubjectRequest.findUniqueOrThrow({ where: { id: requestId } })

  if (status === 'approved' && request.type === 'deletion') {
    await anonymizeCustomer(request.customerId, { adminId })
    status = 'completed'
  }

  // Status update and audit log are atomic: a failed audit write must not leave
  // the DSR as 'pending' (it was resolved), and a resolved DSR with no trail
  // is a POPIA compliance gap.
  return prisma.$transaction(async (tx) => {
    const updated = await tx.dataSubjectRequest.update({
      where: { id: requestId },
      data: { status, resolutionNotes, resolvedByAdminId: adminId, resolvedAt: ['completed', 'rejected'].includes(status) ? new Date() : null },
    })
    await tx.auditLog.create({
      data: { adminUserId: adminId, action: 'RESOLVE_DSR', entity: 'DataSubjectRequest', entityId: requestId, details: { status, type: request.type } }
    })
    return updated
  })
}

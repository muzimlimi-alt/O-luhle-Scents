// Verified-purchase rules for product reviews, shared by the product-page
// review form (routes/reviews.js) and the testimonial form (routes/testimonials.js).
//
// A customer may review a product once, and only after an order containing it
// has been delivered to them. The review is tied to that order line.

import prisma from './prisma.js'

export const REVIEW_TITLE_MAX = 200
export const REVIEW_BODY_MAX = 2000

// Products this customer has received and not reviewed yet, newest order first,
// one entry per product (pointing at its most recent delivered order line).
export async function findReviewableProducts(customerId, { productId } = {}) {
  const [items, reviewed] = await Promise.all([
    prisma.orderItem.findMany({
      where: {
        order: { customerId, status: 'delivered' },
        variant: productId ? { productId } : { isNot: null },
      },
      orderBy: { order: { createdAt: 'desc' } },
      select: {
        id: true,
        order: { select: { orderNumber: true, createdAt: true } },
        variant: { select: { product: { select: { id: true, name: true, primaryImage: true } } } },
      },
    }),
    prisma.productReview.findMany({ where: { customerId }, select: { productId: true } }),
  ])

  const seen = new Set(reviewed.map((r) => r.productId))
  const products = []
  for (const item of items) {
    const product = item.variant?.product
    if (!product || seen.has(product.id)) continue
    seen.add(product.id)
    products.push({
      orderItemId: item.id,
      productId: product.id,
      productName: product.name,
      primaryImage: product.primaryImage,
      orderNumber: item.order.orderNumber,
      orderedAt: item.order.createdAt,
    })
  }
  return products
}

// Checks one review a customer wants to submit. Returns { data } ready for
// prisma.productReview.create, or { status, error } to send back.
export async function checkReview(customerId, { orderItemId, productId, rating, title, body }) {
  if (!orderItemId) {
    return { status: 400, error: 'Reviews can only be left for a delivered order' }
  }
  const stars = Number(rating)
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) {
    return { status: 400, error: 'Choose a rating from 1 to 5 stars' }
  }

  const item = await prisma.orderItem.findUnique({
    where: { id: String(orderItemId) },
    select: {
      order: { select: { customerId: true, status: true } },
      variant: { select: { productId: true, product: { select: { name: true } } } },
    },
  }).catch(() => null) // a malformed UUID is just "not found"
  if (!item || item.order.customerId !== customerId) {
    return { status: 403, error: 'That order item does not belong to you' }
  }
  if (item.order.status !== 'delivered') {
    return { status: 400, error: 'You can only review delivered orders' }
  }
  const reviewedProductId = item.variant?.productId
  if (!reviewedProductId) {
    return { status: 400, error: 'This product is no longer available to review' }
  }
  if (productId && productId !== reviewedProductId) {
    return { status: 400, error: 'That order item is for a different product' }
  }
  const existing = await prisma.productReview.findFirst({
    where: { customerId, productId: reviewedProductId },
    select: { id: true },
  })
  if (existing) {
    return { status: 409, error: `You've already reviewed ${item.variant.product?.name || 'this product'}` }
  }

  const cleanTitle = title ? String(title).trim().slice(0, REVIEW_TITLE_MAX) : ''
  const cleanBody = body ? String(body).trim().slice(0, REVIEW_BODY_MAX) : ''
  return {
    data: {
      productId: reviewedProductId,
      customerId,
      orderItemId: String(orderItemId),
      rating: stars,
      title: cleanTitle || null,
      body: cleanBody || null,
      status: 'pending',
    },
  }
}

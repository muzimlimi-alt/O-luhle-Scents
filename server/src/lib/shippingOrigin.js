/**
 * Shared dispatch-origin helpers.
 *
 * The collection (pickup) address and contact a courier books against are the
 * same regardless of which provider ships the order, so both the TCG routes and
 * the provider-neutral dispatch service resolve them from here — one source of
 * truth, no divergence.
 */

import prisma from './prisma.js'

/**
 * The address a courier collects from: the active Collection Point first, then
 * a WAREHOUSE_ADDRESS setting, else a 503 telling the admin to configure one.
 */
export async function getCollectionAddress() {
  const point = await prisma.collectionPoint.findFirst({
    where: { active: true },
    orderBy: { createdAt: 'asc' },
  })
  if (point) {
    return {
      type: 'business',
      company: 'TOCA',
      street: point.addressLine1 + (point.addressLine2 ? `, ${point.addressLine2}` : ''),
      city: point.city,
      province: point.province,
      postalCode: point.postalCode,
      country: 'ZA',
    }
  }
  const wh = (await prisma.globalSetting.findUnique({ where: { key: 'WAREHOUSE_ADDRESS' } }))?.value
  if (wh) {
    return { type: 'business', company: 'TOCA', street: wh, city: '', province: '', postalCode: '', country: 'ZA' }
  }
  throw Object.assign(
    new Error('No collection address configured — add a Collection Point or set a Warehouse Address in Shipping → General'),
    { status: 503 }
  )
}

/**
 * The contact a courier calls about a pickup. Couriers reject a collection
 * contact with neither a valid email nor mobile number, so fall through the
 * available sources: the active collection point's own phone first, then the
 * store/business settings.
 */
export async function getCollectionContact() {
  const get = async (k) => (await prisma.globalSetting.findUnique({ where: { key: k } }))?.value?.trim() || ''
  const point = await prisma.collectionPoint.findFirst({ where: { active: true }, orderBy: { createdAt: 'asc' } })
  const phone = point?.phone?.trim() || await get('store_phone') || await get('business_phone') || ''
  const email = await get('store_email') || await get('business_email') || ''
  return { name: 'TOCA Fulfillment', phone, email }
}

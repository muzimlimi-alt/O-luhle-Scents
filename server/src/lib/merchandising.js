// Shared homepage merchandising rules, so the storefront sections and the
// automatic "New" badge always agree on what counts.

export const NEW_ARRIVAL_DAYS = 30

// New = launched in the last 30 days. A product without a launch date counts
// from when it was added. A future launch date isn't new yet.
export function newArrivalWhere(now = new Date()) {
  const since = new Date(now.getTime() - NEW_ARRIVAL_DAYS * 24 * 60 * 60 * 1000)
  return {
    OR: [
      { launchDate: { gte: since, lte: now } },
      { launchDate: null, createdAt: { gte: since } },
    ],
  }
}

// "Gifted by TOCA": every gift set, plus any product ticked as a gift pick.
export function giftWhere() {
  return { OR: [{ family: 'GIFT_SET' }, { isGiftPick: true }] }
}

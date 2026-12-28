// Shared homepage merchandising rules, so the storefront sections and the
// automatic "New" badge always agree on what counts. The windows below are
// the defaults; the admin can change them under Catalog → Bestsellers &
// Featured (lib/merchRules.js), and callers pass the saved value in.

export const NEW_ARRIVAL_DAYS = 30

// New = launched in the last `days` days. A product without a launch date
// counts from when it was added. A future launch date isn't new yet.
export function newArrivalWhere(now = new Date(), days = NEW_ARRIVAL_DAYS) {
  const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000)
  return {
    OR: [
      { launchDate: { gte: since, lte: now } },
      { launchDate: null, createdAt: { gte: since } },
    ],
  }
}

// "Best seller" means selling now: paid-for units in the sales window
// (90 days unless the admin changed it). Used
// by both the Bestseller/Popular badges and the sales-ranked sorts
// (Favourites, Best selling, gifts), so a product is never ranked as a best
// seller on sales its badge doesn't count.
// Statuses match REVENUE_STATUSES in lib/financeService.js.
export const SALES_STATUSES = ['paid', 'shipped', 'delivered']
export const BESTSELLER_WINDOW_DAYS = 90

export function salesSince(now = new Date(), days = BESTSELLER_WINDOW_DAYS) {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000)
}

// "Gifted by TOCA": every gift set, plus any product ticked as a gift pick.
export function giftWhere() {
  return { OR: [{ family: 'GIFT_SET' }, { isGiftPick: true }] }
}

import prisma from './prisma.js'

const BASE_CURRENCY = 'ZAR'

// Loaded once per request. Callers inside a hot path (product listing,
// bundles listing, cart preview) should call this at the top of the
// route and pass the returned object through, instead of calling
// `convertPrice` per variant — which fires one DB query per call.
//
// For `ZAR` or an unknown code, `convert` is the identity function and
// no DB query is issued.
export async function loadRate(targetCurrency) {
  if (!targetCurrency || targetCurrency === BASE_CURRENCY) {
    return { code: BASE_CURRENCY, rate: 1, convert: (amount) => amount }
  }
  const rateRow = await prisma.currencyRate.findUnique({
    where: { code: targetCurrency }
  })
  if (!rateRow) {
    return { code: BASE_CURRENCY, rate: 1, convert: (amount) => amount }
  }
  const rate = Number(rateRow.rate)
  return {
    code: targetCurrency,
    rate,
    convert: (amount) => Number(amount) * rate,
  }
}

// Kept for older call-sites that convert a single amount outside a hot
// loop. Prefer `loadRate` + `.convert()` in listings or anything that
// iterates variants.
export async function convertPrice(zarAmount, targetCurrency) {
  if (targetCurrency === BASE_CURRENCY) return zarAmount

  const rateRow = await prisma.currencyRate.findUnique({
    where: { code: targetCurrency }
  })

  if (!rateRow) return zarAmount // Fallback to ZAR

  return Number(zarAmount) * Number(rateRow.rate)
}

/**
 * The Courier Guy (TCG) provider stub.
 *
 * Live API base: https://api.thecourierguy.co.za/
 * Authentication: API key in X-API-KEY header (store in env TCG_API_KEY).
 *
 * To activate: set TCG_API_KEY in .env and replace stub bodies with real
 * fetch calls to TCG's /v1/getRates, /v1/createWaybill, /v1/track endpoints.
 */

export default {
  async getRates({ fromPostal, toPostal, weightKg, lengthCm, widthCm, heightCm }) {
    if (!process.env.TCG_API_KEY) {
      throw new Error('TCG_API_KEY not configured')
    }
    // TODO: implement live rate call
    // const res = await fetch('https://api.thecourierguy.co.za/v1/getRates', { ... })
    throw new Error('TCG live rates not yet implemented')
  },

  async createWaybill(params) {
    if (!process.env.TCG_API_KEY) {
      throw new Error('TCG_API_KEY not configured')
    }
    throw new Error('TCG waybill creation not yet implemented')
  },

  async trackShipment(trackingNumber) {
    // TCG tracking URL: https://www.thecourierguy.co.za/track/?id={trackingNumber}
    // Live API tracking not yet implemented — return empty array so the
    // order tracking view still works via LogisticsEvent fallback.
    return []
  },
}

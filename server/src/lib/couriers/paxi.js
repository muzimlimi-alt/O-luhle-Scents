/**
 * Paxi (PEP stores) provider stub.
 *
 * Network: 2 800+ PEP store collection points, reaching rural areas.
 * Pricing (2025): R59.95 for 7-9 day, R109.95 for 3-5 day.
 * API: https://api.paxi.co.za/ (requires merchant account)
 * Store in env: PAXI_MERCHANT_ID, PAXI_API_KEY
 *
 * Tracking URL: https://www.paxi.co.za/track/{trackingNumber}
 */

export default {
  async getRates() {
    if (!process.env.PAXI_API_KEY) throw new Error('Paxi credentials not configured')
    throw new Error('Paxi live rates not yet implemented')
  },

  async createWaybill() {
    if (!process.env.PAXI_API_KEY) throw new Error('Paxi credentials not configured')
    throw new Error('Paxi waybill creation not yet implemented')
  },

  async trackShipment() {
    return []
  },
}

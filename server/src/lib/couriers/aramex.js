/**
 * Aramex South Africa provider stub.
 *
 * Live API base: https://ws.aramex.net/ShippingAPI.V2/
 * Authentication: WSDL/REST with username + password + account number
 * Store in env: ARAMEX_USERNAME, ARAMEX_PASSWORD, ARAMEX_ACCOUNT_NUMBER
 *
 * Drop-off at Pick n Pay / Checkers / FreshStop using prepaid sleeves.
 * Tracking URL: https://www.aramex.com/track/results?ShipmentNumber={id}
 */

export default {
  async getRates() {
    if (!process.env.ARAMEX_USERNAME) throw new Error('Aramex credentials not configured')
    throw new Error('Aramex live rates not yet implemented')
  },

  async createWaybill() {
    if (!process.env.ARAMEX_USERNAME) throw new Error('Aramex credentials not configured')
    throw new Error('Aramex waybill creation not yet implemented')
  },

  async trackShipment() {
    return []
  },
}

/**
 * Courier provider registry.
 *
 * Each provider exports three async functions:
 *   getRates(params)          -> [{service, price, minDays, maxDays}]
 *   createWaybill(params)     -> {trackingNumber, label (base64 PDF), courierRef}
 *   trackShipment(trackingNo) -> [{status, message, location, timestamp}]
 *
 * The MANUAL provider is the only real implementation — others are stubs
 * ready for live-API wiring when TOCA onboards a courier account.
 */

import manual from './manual.js'
import tcg from './tcg.js'
import bobgo from './bobgo.js'
import aramex from './aramex.js'
import paxi from './paxi.js'

const PROVIDERS = {
  MANUAL: manual,
  TCG: tcg,
  BOBGO: bobgo,
  ARAMEX: aramex,
  PAXI: paxi,
}

export function getProvider(carrierCode) {
  return PROVIDERS[carrierCode?.toUpperCase()] ?? PROVIDERS.MANUAL
}

export default PROVIDERS

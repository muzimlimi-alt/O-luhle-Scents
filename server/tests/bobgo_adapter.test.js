/**
 * Bob Go adapter — pure-logic unit tests.
 *
 * Covers the normalizers and status mapping only (no network, no DB). Live calls
 * (getRates/createShipment/trackShipment/etc.) require a Bob Go sandbox API key
 * and are exercised separately once that key is configured.
 *
 * Run: npm run test:bobgo
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeRates, normalizeShipment, mapBobgoStatus } from '../src/lib/couriers/bobgo.js'

// ── mapBobgoStatus ──────────────────────────────────────────────────────────

test('mapBobgoStatus maps every documented Bob Go status to TOCA vocabulary', () => {
  const cases = {
    'pending-collection': 'PENDING',
    'awaiting-dropoff': 'PENDING',
    'collected': 'PICKED_UP',
    'in-transit': 'IN_TRANSIT',
    'out-for-delivery': 'OUT_FOR_DELIVERY',
    'ready-for-pickup': 'OUT_FOR_DELIVERY',
    'delivered': 'DELIVERED',
    'finalised': 'DELIVERED',
    'returned-to-sender': 'RETURNED',
    'collection-exception': 'DELIVERY_FAILED',
    'delivery-exception': 'DELIVERY_FAILED',
    'failed-collection': 'DELIVERY_FAILED',
    'failed-delivery': 'DELIVERY_FAILED',
    'cancelled': 'CANCELLED',
    'cancelled-by-courier': 'CANCELLED',
  }
  for (const [bobgo, toca] of Object.entries(cases)) {
    assert.equal(mapBobgoStatus(bobgo), toca, `${bobgo} → ${toca}`)
  }
})

test('mapBobgoStatus is case-insensitive and null-safe', () => {
  assert.equal(mapBobgoStatus('IN-TRANSIT'), 'IN_TRANSIT')
  assert.equal(mapBobgoStatus('Delivered'), 'DELIVERED')
  assert.equal(mapBobgoStatus(null), null)
  assert.equal(mapBobgoStatus(undefined), null)
  assert.equal(mapBobgoStatus(''), null)
})

test('mapBobgoStatus falls back to IN_TRANSIT for unknown statuses', () => {
  assert.equal(mapBobgoStatus('some-new-courier-status'), 'IN_TRANSIT')
})

// ── normalizeRates ────────────────────────────────────────────────────────────

test('normalizeRates flattens provider rate requests, keeps only success, sorts cheapest-first', () => {
  const resp = {
    id: 'rr_123',
    provider_rate_requests: [
      {
        provider_slug: 'the-courier-guy',
        provider_name: 'The Courier Guy',
        status: 'success',
        responses: [
          { service_level_code: 'ECO', service_level_name: 'Economy', rate_amount: 95.5, rate_amount_excl_vat: 83.04, charged_weight_kg: 1, status: 'success' },
          { service_level_code: 'OVN', service_level_name: 'Overnight', rate_amount: 149.99, status: 'success' },
          { service_level_code: 'BAD', rate_amount: 10, status: 'failed' }, // dropped
        ],
      },
      {
        provider_slug: 'ram',
        provider_name: 'RAM',
        status: 'success',
        responses: [
          { service_level_code: 'STD', service_level_name: 'Standard', rate_amount: 72.0, status: 'success' },
        ],
      },
    ],
  }

  const rates = normalizeRates(resp)
  assert.equal(rates.length, 3, 'drops the failed service level')
  // cheapest-first
  assert.deepEqual(rates.map(r => r.price), [72.0, 95.5, 149.99])
  // selected rate request id propagated
  assert.ok(rates.every(r => r.selectedRateRequestId === 'rr_123'))
  // provider attribution preserved
  const ram = rates.find(r => r.providerSlug === 'ram')
  assert.equal(ram.providerName, 'RAM')
  assert.equal(ram.service, 'Standard')
  // vat-exclusive carried when present, null otherwise
  const eco = rates.find(r => r.serviceLevelCode === 'ECO')
  assert.equal(eco.priceExclVat, 83.04)
  const ovn = rates.find(r => r.serviceLevelCode === 'OVN')
  assert.equal(ovn.priceExclVat, null)
})

test('normalizeRates returns [] for empty / malformed responses', () => {
  assert.deepEqual(normalizeRates(null), [])
  assert.deepEqual(normalizeRates({}), [])
  assert.deepEqual(normalizeRates({ provider_rate_requests: [] }), [])
  assert.deepEqual(normalizeRates({ provider_rate_requests: [{ provider_slug: 'x', responses: [] }] }), [])
})

test('normalizeRates defaults missing service name/code without throwing', () => {
  const rates = normalizeRates({
    provider_rate_requests: [
      { provider_slug: 'x', responses: [{ rate_amount: 50, status: 'success' }] },
    ],
  })
  assert.equal(rates.length, 1)
  assert.equal(rates[0].service, 'Standard')
  assert.equal(rates[0].serviceLevelCode, 'ECO')
})

// ── normalizeShipment ───────────────────────────────────────────────────────

test('normalizeShipment treats success submission as confirmed', () => {
  const s = normalizeShipment({
    id: 987,
    tracking_reference: 'BG-ABC123',
    provider_tracking_reference: 'TCG999',
    status: 'pending-collection',
    submission_status: 'success',
    provider_slug: 'the-courier-guy',
    rate_amount: 95.5,
  })
  assert.equal(s.trackingNumber, 'BG-ABC123')
  assert.equal(s.shipmentId, 987)
  assert.equal(s.providerTrackingReference, 'TCG999')
  assert.equal(s.submissionStatus, 'success')
  assert.equal(s.status, 'PENDING')
  assert.equal(s.confirmed, true)
  assert.equal(s.rate, 95.5)
})

test('normalizeShipment is NOT confirmed while submission is still pending', () => {
  const s = normalizeShipment({
    id: 1,
    tracking_reference: 'BG-PENDING',
    provider_tracking_reference: null, // courier waybill not issued yet
    status: '',
    submission_status: 'pending-rates',
  })
  assert.equal(s.confirmed, false, 'async booking not yet accepted')
  assert.equal(s.providerTrackingReference, null)
})

test('normalizeShipment is NOT confirmed when submission succeeded but shipment failed/cancelled', () => {
  const s = normalizeShipment({
    id: 2,
    tracking_reference: 'BG-X',
    status: 'cancelled-by-courier',
    submission_status: 'success',
  })
  assert.equal(s.confirmed, false, 'a cancelled shipment is never confirmed even if submission succeeded')
  assert.equal(s.status, 'CANCELLED')
})

test('normalizeShipment is null-safe', () => {
  const s = normalizeShipment(null)
  assert.equal(s.trackingNumber, null)
  assert.equal(s.confirmed, false)
})

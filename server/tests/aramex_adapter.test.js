/**
 * Unit tests for the Aramex adapter's pure logic:
 *   - normalizeRates: flatten GetRate results into the shared contract, skipping
 *     unpriced/unavailable services (never fabricating a rate).
 *   - mapAramexStatus / normalizeTracking: map free-text events to the internal
 *     status vocabulary and the shared timeline shape.
 *   - isAuthFailure / isSuccessCode: credential + status-code interpretation.
 * No network, no DB.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizeRates, mapAramexStatus, normalizeTracking, isAuthFailure, isSuccessCode, ARAMEX_SERVICES,
} from '../src/lib/couriers/aramex.js'

// Shape the Promise.allSettled results getRates passes to normalizeRates.
const ok = (svc, data) => ({ status: 'fulfilled', value: { svc, data } })
const rej = (reason) => ({ status: 'rejected', reason })

test('normalizeRates: priced services become bookable rates with friendly names', () => {
  const rates = normalizeRates([
    ok('ONP', { rate: 149.9, expected_delivery_date: null, chargeable_weight: 1.2 }),
    ok('PEC', { rate: 89.5 }),
  ])
  assert.equal(rates.length, 2)
  const onp = rates.find(r => r.serviceLevelCode === 'ONP')
  assert.equal(onp.service, ARAMEX_SERVICES.ONP) // "Overnight"
  assert.equal(onp.price, 149.9)
  assert.equal(onp.providerName, 'Aramex')
  assert.equal(onp.chargeableWeightKg, 1.2)
})

test('normalizeRates: unpriced / failed services are skipped, never fabricated', () => {
  const rates = normalizeRates([
    ok('ONP', { rate: 0, status_description: 'Service not available for this route' }),
    ok('PEC', { status_description: 'No rate' }),      // no rate field
    rej(Object.assign(new Error('timeout'), { status: 500 })),
    ok('PEX', { rate: 120 }),
  ])
  assert.equal(rates.length, 1)
  assert.equal(rates[0].serviceLevelCode, 'PEX')
})

test('normalizeRates: empty input yields no rates', () => {
  assert.deepEqual(normalizeRates([]), [])
})

test('mapAramexStatus: free text maps to the internal vocabulary', () => {
  assert.equal(mapAramexStatus('Shipment delivered — POD captured'), 'DELIVERED')
  assert.equal(mapAramexStatus('Out for delivery'), 'OUT_FOR_DELIVERY')
  assert.equal(mapAramexStatus('Collected from sender'), 'PICKED_UP')
  assert.equal(mapAramexStatus('Received at JNB hub'), 'IN_TRANSIT')
  assert.equal(mapAramexStatus('Returned to sender'), 'RETURNED')
  assert.equal(mapAramexStatus('Delivery exception — address query'), 'DELIVERY_FAILED')
  assert.equal(mapAramexStatus('something unrecognised'), 'IN_TRANSIT') // safe default
  assert.equal(mapAramexStatus(''), 'IN_TRANSIT')
})

test('normalizeTracking: builds the shared timeline; last event drives summary', () => {
  const data = {
    status_code: 200,
    tracking_information: [
      { action_date: '2026-12-20', tracking_code: 'SC', customer_description: 'Collected from sender', location: 'Durban', update_country: 'South Africa' },
      { action_date: '2026-12-21', tracking_code: 'IT', description: 'In transit to hub', location: 'Johannesburg' },
      { action_date: '2026-12-22', tracking_code: 'DL', customer_description: 'Delivered', location: 'Pretoria' },
    ],
  }
  const t = normalizeTracking(data)
  assert.equal(t.events.length, 3)
  assert.equal(t.status, 'DELIVERED')
  assert.equal(t.events[0].status, 'PICKED_UP')
  assert.equal(t.events[0].location, 'Durban, South Africa')
  assert.equal(t.events[1].message, 'In transit to hub')
})

test('normalizeTracking: no events -> IN_TRANSIT default, empty list', () => {
  const t = normalizeTracking({ status_code: 200, tracking_information: [] })
  assert.deepEqual(t.events, [])
  assert.equal(t.status, 'IN_TRANSIT')
})

test('isAuthFailure: detects credential problems in status_description', () => {
  assert.equal(isAuthFailure({ status_description: 'Authentication failed' }), true)
  assert.equal(isAuthFailure({ status_description: 'Invalid credentials supplied' }), true)
  assert.equal(isAuthFailure({ status_description: 'Incorrect password' }), true)
  assert.equal(isAuthFailure({ status_description: 'Rate calculated successfully' }), false)
  assert.equal(isAuthFailure({}), false)
})

test('isSuccessCode: accepts 0/1/200, rejects others', () => {
  assert.equal(isSuccessCode(200), true)
  assert.equal(isSuccessCode(0), true)
  assert.equal(isSuccessCode(1), true)
  assert.equal(isSuccessCode(500), false)
  assert.equal(isSuccessCode(null), false)
  assert.equal(isSuccessCode(''), false)
})

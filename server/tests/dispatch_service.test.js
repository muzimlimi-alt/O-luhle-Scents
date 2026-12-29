/**
 * Unit tests for the provider-neutral dispatch service's pure logic:
 *   - classifyBooking: the critical "accepted != confirmed" async gate.
 *   - providerForOrder: resolving which courier an order shipped with.
 * No network, no DB writes, no real shipments.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { classifyBooking, providerForOrder, PROVIDERS } from '../src/lib/dispatchService.js'

test('classifyBooking: TCG synchronous success is CONFIRMED', () => {
  const r = classifyBooking({ confirmed: true })
  assert.equal(r.bookingState, 'CONFIRMED')
  assert.equal(r.confirmed, true)
  assert.equal(r.failed, false)
})

test('classifyBooking: Bob Go accepted-but-processing is PENDING, not confirmed', () => {
  // The core guardrail: an accepted submission the carrier has NOT yet confirmed
  // must never be treated as a shipped order.
  const r = classifyBooking({ confirmed: false, submissionStatus: 'processing' })
  assert.equal(r.bookingState, 'BOOKING_PENDING')
  assert.equal(r.confirmed, false)
  assert.equal(r.failed, false)
})

test('classifyBooking: no submission status yet is PENDING (ambiguous, not failed)', () => {
  const r = classifyBooking({ confirmed: false })
  assert.equal(r.bookingState, 'BOOKING_PENDING')
  assert.equal(r.failed, false)
})

test('classifyBooking: in-flight Bob Go statuses are PENDING, never FAILED', () => {
  // Regression: the live sandbox returns submission_status "pending-rates"
  // right after booking. An unfamiliar in-flight status must NOT be read as a
  // failed booking — only an explicit failure status is FAILED.
  for (const sub of ['pending-rates', 'pending-provider', 'processing', 'submitted', 'PENDING-RATES']) {
    const r = classifyBooking({ confirmed: false, submissionStatus: sub })
    assert.equal(r.bookingState, 'BOOKING_PENDING', `submissionStatus=${sub}`)
    assert.equal(r.failed, false, `submissionStatus=${sub}`)
  }
})

test('classifyBooking: success submission with confirmed flag is CONFIRMED', () => {
  const r = classifyBooking({ confirmed: true, submissionStatus: 'success' })
  assert.equal(r.bookingState, 'CONFIRMED')
})

test('classifyBooking: explicit non-processing failure status is FAILED', () => {
  for (const sub of ['failed', 'cancelled', 'error']) {
    const r = classifyBooking({ confirmed: false, submissionStatus: sub })
    assert.equal(r.bookingState, 'FAILED', `submissionStatus=${sub}`)
    assert.equal(r.failed, true)
  }
})

test('providerForOrder: dispatch snapshot provider wins', () => {
  assert.equal(providerForOrder({ shippingSnapshot: { dispatch: { provider: 'BOBGO' } } }), 'BOBGO')
  assert.equal(providerForOrder({ shippingSnapshot: { dispatch: { provider: 'TCG' } } }), 'TCG')
})

test('providerForOrder: unknown snapshot provider is ignored, falls through', () => {
  // A snapshot naming a provider we do not know must not be trusted blindly.
  assert.equal(providerForOrder({ shippingSnapshot: { dispatch: { provider: 'NOPE' } }, courierName: 'Bob Go' }), 'BOBGO')
})

test('providerForOrder: legacy orders resolve from courierName', () => {
  assert.equal(providerForOrder({ courierName: 'The Courier Guy' }), 'TCG')
  assert.equal(providerForOrder({ courierName: 'Bob Go' }), 'BOBGO')
})

test('providerForOrder: default is TCG (the safe fallback)', () => {
  assert.equal(providerForOrder({}), 'TCG')
  assert.equal(providerForOrder({ courierName: null }), 'TCG')
})

test('PROVIDERS registry: TCG synchronous, Bob Go async', () => {
  assert.equal(PROVIDERS.TCG.async, false)
  assert.equal(PROVIDERS.BOBGO.async, true)
  assert.equal(PROVIDERS.TCG.defaultService, 'ECO')
})

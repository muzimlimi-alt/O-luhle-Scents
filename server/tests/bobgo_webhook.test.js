/**
 * Unit tests for the Bob Go webhook's security-critical pure logic:
 *   - verifyBobgoSignature: HMAC-SHA256 gate (valid passes; tampered body,
 *     wrong secret, missing/empty signature all fail).
 *   - extractRef: finding the tracking reference across payload shapes.
 * No network, no DB.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { verifyBobgoSignature, extractRef } from '../src/routes/bobgo_webhooks.js'

const SECRET = 'whsec_test_12345'
const sign = (body, secret = SECRET) => createHmac('sha256', secret).update(Buffer.from(body)).digest('base64')

test('verifyBobgoSignature: a correctly signed body passes', () => {
  const body = JSON.stringify({ tracking_reference: 'ABC123', status: 'in-transit' })
  assert.equal(verifyBobgoSignature(Buffer.from(body), sign(body), SECRET), true)
})

test('verifyBobgoSignature: tolerates a sha256= prefix', () => {
  const body = JSON.stringify({ tracking_reference: 'ABC123' })
  assert.equal(verifyBobgoSignature(Buffer.from(body), 'sha256=' + sign(body), SECRET), true)
})

test('verifyBobgoSignature: a tampered body fails', () => {
  const body = JSON.stringify({ tracking_reference: 'ABC123', status: 'in-transit' })
  const sig = sign(body)
  const tampered = JSON.stringify({ tracking_reference: 'ABC123', status: 'delivered' })
  assert.equal(verifyBobgoSignature(Buffer.from(tampered), sig, SECRET), false)
})

test('verifyBobgoSignature: a signature from the wrong secret fails', () => {
  const body = JSON.stringify({ tracking_reference: 'ABC123' })
  assert.equal(verifyBobgoSignature(Buffer.from(body), sign(body, 'other-secret'), SECRET), false)
})

test('verifyBobgoSignature: missing signature, empty body, or no secret all fail', () => {
  const body = JSON.stringify({ tracking_reference: 'ABC123' })
  assert.equal(verifyBobgoSignature(Buffer.from(body), '', SECRET), false)
  assert.equal(verifyBobgoSignature(Buffer.from(body), null, SECRET), false)
  assert.equal(verifyBobgoSignature(Buffer.from(''), sign(''), SECRET), false)
  assert.equal(verifyBobgoSignature(Buffer.from(body), sign(body), ''), false)
})

test('extractRef: finds the reference across Bob Go payload shapes', () => {
  assert.equal(extractRef({ tracking_reference: 'R1' }), 'R1')
  assert.equal(extractRef({ custom_tracking_reference: 'R2' }), 'R2')
  assert.equal(extractRef({ shipment_tracking_reference: 'R3' }), 'R3')
  assert.equal(extractRef({ data: { tracking_reference: 'R4' } }), 'R4')
  assert.equal(extractRef({ shipment: { tracking_reference: 'R5' } }), 'R5')
})

test('extractRef: returns null when no reference is present', () => {
  assert.equal(extractRef({ status: 'in-transit' }), null)
  assert.equal(extractRef({}), null)
  assert.equal(extractRef(), null)
})

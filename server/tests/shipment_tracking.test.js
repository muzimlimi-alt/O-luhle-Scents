// Shipment tracking + notification test suite — the customer-facing tracking
// work: dispatch-email rendering, TCG webhook security (spoofing + secret gate),
// and public-tracking privacy/validation.
//
//   cd server && npm run test:tracking
//
// Uses Node's built-in test runner (no extra dependency). Pure render functions
// are tested directly; the webhook and tracking routers are mounted on a
// throwaway Express app. Every case here is side-effect-free: the email
// builders don't send, and every webhook/tracking request uses an unknown
// tracking reference, which short-circuits before any courier call or DB write.

import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'path'
import { fileURLToPath } from 'url'
import dotenv from 'dotenv'
import express from 'express'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '../.env') })
delete process.env.TCG_WEBHOOK_SECRET // start from a known state

const { buildOrderDispatchedEmail, buildOrderDeliveredEmail, sendOrderDispatched } = await import('../src/utils/email.js')
const { detectShipmentExceptions } = await import('../src/lib/shipmentExceptions.js')
const prisma = (await import('../src/lib/prisma.js')).default
const tcgWebhookRouter = (await import('../src/routes/tcg_webhooks.js')).default
const trackingRouter = (await import('../src/routes/tracking.js')).default

const mockOrder = (over = {}) => ({
  orderNumber: 'OSC-TEST-1',
  trackingNumber: 'ABC123',
  courierName: 'The Courier Guy',
  customer: { name: 'Test Customer', email: 't@example.com' },
  items: [{ productNameSnapshot: 'Antiqué', variantLabelSnapshot: '50ml', priceAtPurchase: 100, quantity: 1 }],
  ...over,
})

// ── Dispatch / delivery email rendering ───────────────────────────────────────
describe('dispatch email rendering', () => {
  test('includes order ref, tracking number, courier and a correct track link', () => {
    const { subject, html } = buildOrderDispatchedEmail(mockOrder())
    assert.ok(subject.includes('OSC-TEST-1'), 'subject carries the order number')
    assert.ok(html.includes('ABC123'), 'body shows the tracking number')
    assert.ok(html.includes('The Courier Guy'), 'body shows the courier')
    assert.ok(/Track your order/i.test(html), 'body has a Track button')
    assert.ok(html.includes('track.html?number=ABC123'), 'track link points at the shared tracking page with the number')
  })

  test('greets the customer by first name', () => {
    const { html } = buildOrderDispatchedEmail(mockOrder({ customer: { name: 'Muzi Mlimi', email: 'm@example.com' } }))
    assert.ok(html.includes('Muzi'), 'uses the first name')
    assert.ok(!html.includes('Mlimi'), 'does not leak the full name into the greeting')
  })

  test('renders without a tracking number (no track button, no crash)', () => {
    const { html } = buildOrderDispatchedEmail(mockOrder({ trackingNumber: null }))
    assert.ok(html.includes('OSC-TEST-1'), 'still shows the order')
    assert.ok(!/Track your order/i.test(html), 'no track button when there is nothing to track')
  })

  test('escapes HTML in courier-supplied fields', () => {
    const { html } = buildOrderDispatchedEmail(mockOrder({ courierName: '<script>alert(1)</script>' }))
    assert.ok(!html.includes('<script>alert(1)</script>'), 'raw script tag is not emitted')
    assert.ok(html.includes('&lt;script&gt;'), 'it is HTML-escaped instead')
  })

  test('delivered email renders with the order reference', () => {
    const { subject, html } = buildOrderDeliveredEmail(mockOrder())
    assert.ok(subject.includes('OSC-TEST-1'))
    assert.ok(/delivered/i.test(html))
  })
})

// ── Webhook security + public tracking (throwaway app) ────────────────────────
describe('webhook + tracking endpoints', () => {
  let server, base
  const post = (p, body, qs = '') => fetch(`${base}${p}${qs}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })

  before(async () => {
    const app = express()
    app.use(express.json())
    app.use('/api/webhooks/tcg', tcgWebhookRouter)
    app.use('/api/tracking', trackingRouter)
    await new Promise((res) => { server = app.listen(0, res) })
    base = `http://localhost:${server.address().port}`
  })
  after(() => { server?.close() })

  test('forged tracking-event for an unknown reference is ignored (no spoof)', async () => {
    delete process.env.TCG_WEBHOOK_SECRET
    const r = await post('/api/webhooks/tcg/tracking-event', {
      custom_tracking_reference: 'DOES-NOT-EXIST-9', status: 'delivered',
      tracking_events: [{ status: 'delivered', message: 'Delivered (forged)' }],
    })
    assert.equal(r.status, 200)
    const body = await r.json()
    assert.equal(body.ok, true)
    assert.match(body.skipped || '', /unknown tracking reference/)
  })

  test('shipment-note fails closed without a secret, skips an unknown reference once authenticated', async () => {
    // Fail-closed: with no secret configured the note endpoint is 404 (notes
    // can't be re-verified against the courier, so they rely on the shared
    // secret — see the shipment-note hardening).
    const noSecret = await post('/api/webhooks/tcg/shipment-note', {
      shipment_custom_tracking_reference: 'DOES-NOT-EXIST-9', message: '<script>alert(1)</script> hi',
    })
    assert.equal(noSecret.status, 404, 'rejected while no secret is set')

    // With the secret set and the correct token, a forged note for an unknown
    // reference is accepted-but-skipped (never stored against a real order).
    process.env.TCG_WEBHOOK_SECRET = 'unit-test-secret'
    try {
      const r = await post('/api/webhooks/tcg/shipment-note', {
        shipment_custom_tracking_reference: 'DOES-NOT-EXIST-9', message: '<script>alert(1)</script> hi',
      }, '?token=unit-test-secret')
      assert.equal(r.status, 200)
      assert.match((await r.json()).skipped || '', /unknown tracking reference/)
    } finally {
      delete process.env.TCG_WEBHOOK_SECRET
    }
  })

  test('secret gate: 404 without token, 404 wrong token, 200 correct token', async () => {
    process.env.TCG_WEBHOOK_SECRET = 'unit-test-secret'
    try {
      const noTok = await post('/api/webhooks/tcg/tracking-event', { custom_tracking_reference: 'X' })
      const wrong = await post('/api/webhooks/tcg/tracking-event', { custom_tracking_reference: 'X' }, '?token=nope')
      const right = await post('/api/webhooks/tcg/tracking-event', { custom_tracking_reference: 'DOES-NOT-EXIST-9' }, '?token=unit-test-secret')
      assert.equal(noTok.status, 404, 'missing token rejected')
      assert.equal(wrong.status, 404, 'wrong token rejected')
      assert.equal(right.status, 200, 'correct token accepted')
    } finally {
      delete process.env.TCG_WEBHOOK_SECRET
    }
  })

  test('public tracking: unknown number returns 404 and leaks no data', async () => {
    const r = await fetch(`${base}/api/tracking/DOES-NOT-EXIST-9`)
    assert.equal(r.status, 404)
    const body = await r.json()
    assert.ok(body.error, 'has an error message')
    const keys = Object.keys(body)
    assert.ok(!keys.some((k) => /email|name|address|phone|customer/i.test(k)), 'no customer fields in the response')
  })
})

// ── Dispatch-notification status recording ────────────────────────────────────
// The dispatch email records its own outcome on the order (dispatchEmailStatus /
// At / Error) so admins see sent/failed in the order drawer and can retry without
// rebooking. We exercise the SKIPPED branch end to end: an order with no customer
// email records a status and sends NOTHING (no live mail), proving the recorder
// writes the columns. The SENT/FAILED strings share this same write path.
describe('dispatch notification status recording', () => {
  test('records SKIPPED (and sends no email) when the order has no customer email', async () => {
    const order = await prisma.order.create({
      data: { orderNumber: `TEST-DISP-${Date.now()}`, totalAmount: 0, status: 'shipped', trackingNumber: 'TESTREF-SKIP' },
      select: { id: true },
    })
    try {
      const outcome = await sendOrderDispatched(order.id)
      assert.equal(outcome.ok, false, 'no email means not ok')
      assert.equal(outcome.skipped, true, 'flagged as skipped, not a hard failure')

      const fresh = await prisma.order.findUnique({
        where: { id: order.id },
        select: { dispatchEmailStatus: true, dispatchEmailAt: true, dispatchEmailError: true },
      })
      assert.equal(fresh.dispatchEmailStatus, 'SKIPPED', 'status recorded')
      assert.ok(fresh.dispatchEmailAt instanceof Date, 'timestamp recorded')
      assert.match(fresh.dispatchEmailError || '', /email/i, 'reason recorded')
    } finally {
      await prisma.order.delete({ where: { id: order.id } })
    }
  })
})

// ── Shipment exception detection ──────────────────────────────────────────────
// Computed live view over order/logistics data. We create throwaway orders that
// each trip a specific rule, then assert on exactly those order ids (real data
// in the dev DB must not sway the result). Cleaned up in finally.
describe('shipment exception detection', () => {
  test('flags the right type/severity per rule and excludes cancelled orders', async () => {
    const tag = `TEST-EXC-${Date.now()}`
    const sixDaysAgo = new Date(Date.now() - 6 * 24 * 60 * 60 * 1000)
    const mk = (over) => prisma.order.create({ data: { orderNumber: `${tag}-${over._n}`, totalAmount: 0, ...stripN(over) }, select: { id: true } })
    const stripN = ({ _n, ...rest }) => rest

    const a = await mk({ _n: 'A', status: 'shipped', trackingNumber: null })                                   // SHIPPED_NO_TRACKING (high)
    const b = await mk({ _n: 'B', status: 'processing', trackingNumber: 'EXC-B', dispatchEmailStatus: 'FAILED', dispatchEmailError: 'smtp 550' }) // DISPATCH_EMAIL_FAILED (low)
    const c = await mk({ _n: 'C', status: 'paid', paymentStatus: 'paid', trackingNumber: null, createdAt: sixDaysAgo }) // AWAITING_FULFILMENT (high)
    const d = await mk({ _n: 'D', status: 'cancelled', shippingStatus: 'RETURNED', trackingNumber: 'EXC-D' })   // excluded (cancelled)
    const ids = new Set([a.id, b.id, c.id, d.id])

    try {
      const { exceptions } = await detectShipmentExceptions()
      const mine = Object.fromEntries(exceptions.filter((e) => ids.has(e.orderId)).map((e) => [e.orderId, e]))

      assert.ok(mine[a.id], 'shipped-without-tracking order is flagged')
      assert.equal(mine[a.id].issues[0].type, 'SHIPPED_NO_TRACKING')
      assert.equal(mine[a.id].worstSeverity, 'high')

      assert.ok(mine[b.id], 'dispatch-email-failed order is flagged')
      assert.equal(mine[b.id].issues[0].type, 'DISPATCH_EMAIL_FAILED')
      assert.equal(mine[b.id].worstSeverity, 'low')

      assert.ok(mine[c.id], 'paid-but-unshipped order is flagged')
      assert.equal(mine[c.id].issues[0].type, 'AWAITING_FULFILMENT')
      assert.equal(mine[c.id].worstSeverity, 'high', '6 days old → high')

      assert.ok(!mine[d.id], 'cancelled order is NOT flagged')
    } finally {
      await prisma.order.deleteMany({ where: { id: { in: [a.id, b.id, c.id, d.id] } } })
    }
  })
})

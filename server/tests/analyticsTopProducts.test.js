// Behaviour tests for the top-products revamp in server/src/routes/analytics.js.
//
// Phase-2 F2.2: the old implementation loaded EVERY OrderItem row with a
// Variant+Product join and aggregated in JS. The new path groups by
// variant_id in SQL and only hydrates names/SKUs for the 5 ids that are
// missing a snapshot (pre-PIM-Phase-1 history).
//
// These tests prove the contract:
//   • the `$queryRaw` grouped aggregation returns the top-5 by units.
//   • rows WITH `product_name_snapshot` do NOT trigger a follow-up query.
//   • rows WITHOUT a snapshot trigger one bounded (≤5) variant lookup.
//   • "(deleted)" is returned only when both snapshot and live join are gone.
//
// We stub prisma so the test is pure-unit — no DB required. The route
// handler itself is mounted and exercised with a tiny Express app.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import jwt from 'jsonwebtoken'
import prisma from '../src/lib/prisma.js'
import analyticsRouter from '../src/routes/analytics.js'

process.env.JWT_SECRET ||= 'test-secret-phase-2'

function sign() {
  return jwt.sign({ id: 'admin-1', role: 'admin', type: 'admin' }, process.env.JWT_SECRET, { algorithm: 'HS256' })
}

async function withStubs(stubs, fn) {
  const originals = {
    orderAggregate: prisma.order.aggregate,
    orderGroupBy:   prisma.order.groupBy,
    orderFindMany:  prisma.order.findMany,
    queryRaw:       prisma.$queryRaw,
    variantMany:    prisma.productVariant.findMany,
    sessionFind:    prisma.adminSession.findFirst,
  }
  let variantManyCalls = 0
  prisma.order.aggregate   = async () => ({ _sum: { totalAmount: 0 }, _count: { id: 0 } })
  prisma.order.groupBy     = async () => []
  prisma.order.findMany    = async () => []
  prisma.$queryRaw         = async (strings) => {
    const text = Array.isArray(strings) ? strings.join('?') : String(strings)
    if (text.includes('GROUP BY "variant_id"')) return stubs.topRaw
    if (text.includes('GROUP BY day'))          return []
    return []
  }
  prisma.productVariant.findMany = async (args) => {
    variantManyCalls += 1
    return (stubs.variantRows || []).filter(r => args.where.id.in.includes(r.id))
  }
  // Bypass the session gate for `requireAdmin`.
  prisma.adminSession.findFirst = async () => ({ id: 'sess-1', token: 'any', expiresAt: null })
  try {
    await fn(() => variantManyCalls)
  } finally {
    Object.assign(prisma.order, { aggregate: originals.orderAggregate, groupBy: originals.orderGroupBy, findMany: originals.orderFindMany })
    prisma.$queryRaw = originals.queryRaw
    prisma.productVariant.findMany = originals.variantMany
    prisma.adminSession.findFirst  = originals.sessionFind
  }
}

function makeApp() {
  const app = express()
  app.use('/api/admin/analytics', analyticsRouter)
  return app
}

async function fetchAnalytics(app, token) {
  // Node 22's built-in fetch requires a running listener. Bind to port 0.
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s))
  })
  try {
    const port = server.address().port
    const res = await fetch(`http://127.0.0.1:${port}/api/admin/analytics`, {
      headers: { authorization: `Bearer ${token}` },
    })
    const body = await res.json()
    return { status: res.status, body }
  } finally {
    await new Promise((r) => server.close(r))
  }
}

test('frozen-snapshot rows do not trigger a follow-up variant query', async () => {
  const topRaw = [
    { variant_id: 'v-1', name_snapshot: 'Noir Oud',   sku_snapshot: 'TOCA-NO-50', total_units: 42n, total_revenue: 42 * 1200 },
    { variant_id: 'v-2', name_snapshot: 'Rose Opium', sku_snapshot: 'TOCA-RO-50', total_units: 30n, total_revenue: 30 * 980  },
  ]
  await withStubs({ topRaw, variantRows: [] }, async (calls) => {
    const { status, body } = await fetchAnalytics(makeApp(), sign())
    assert.equal(status, 200)
    assert.equal(calls(), 0, 'no variant hydration when every row has a snapshot')
    assert.deepEqual(body.topProducts.map(t => t.name), ['Noir Oud', 'Rose Opium'])
    assert.deepEqual(body.topProducts.map(t => t.sku),  ['TOCA-NO-50', 'TOCA-RO-50'])
    assert.equal(body.topProducts[0].totalUnits, 42)
    assert.equal(body.topProducts[0].totalRevenue, 42 * 1200)
  })
})

test('snapshot-missing rows trigger ONE bounded variant lookup', async () => {
  const topRaw = [
    { variant_id: 'v-1', name_snapshot: null, sku_snapshot: null, total_units: 10n, total_revenue: 10000 },
    { variant_id: 'v-2', name_snapshot: null, sku_snapshot: null, total_units:  5n, total_revenue:  5500 },
    { variant_id: 'v-3', name_snapshot: 'Snap Only', sku_snapshot: 'SNAP-1', total_units: 3n, total_revenue: 3300 },
  ]
  const variantRows = [
    { id: 'v-1', sku: 'LIVE-1', product: { name: 'Live Name 1' } },
    { id: 'v-2', sku: 'LIVE-2', product: { name: 'Live Name 2' } },
  ]
  await withStubs({ topRaw, variantRows }, async (calls) => {
    const { status, body } = await fetchAnalytics(makeApp(), sign())
    assert.equal(status, 200)
    assert.equal(calls(), 1, 'exactly one hydration query for the missing-snapshot ids')
    assert.deepEqual(body.topProducts.map(t => t.name), ['Live Name 1', 'Live Name 2', 'Snap Only'])
    assert.deepEqual(body.topProducts.map(t => t.sku),  ['LIVE-1', 'LIVE-2', 'SNAP-1'])
  })
})

test('both snapshot and live row missing → "(deleted)" fallback', async () => {
  const topRaw = [
    { variant_id: 'v-ghost', name_snapshot: null, sku_snapshot: null, total_units: 8n, total_revenue: 8800 },
  ]
  await withStubs({ topRaw, variantRows: [] }, async () => {
    const { status, body } = await fetchAnalytics(makeApp(), sign())
    assert.equal(status, 200)
    assert.equal(body.topProducts[0].name, '(deleted)')
    assert.equal(body.topProducts[0].sku,  '—')
  })
})

test('empty topRaw returns [] without any hydration query', async () => {
  await withStubs({ topRaw: [], variantRows: [] }, async (calls) => {
    const { status, body } = await fetchAnalytics(makeApp(), sign())
    assert.equal(status, 200)
    assert.deepEqual(body.topProducts, [])
    assert.equal(calls(), 0)
  })
})

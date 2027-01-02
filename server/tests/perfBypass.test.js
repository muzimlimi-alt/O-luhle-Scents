// Phase 7 F7.1 — the cart/preview/order-creation rate limiters skip
// their per-IP cap when BOTH:
//   • PERF_BYPASS_TOKEN is set in the server env, AND
//   • the request carries a matching `x-perf-bypass` header.
//
// This test exercises the skip hook directly against the exported
// limiters. It proves:
//   1. With no token in env, the bypass is inert — no header value
//      can open the limiter. (Fails closed by default.)
//   2. With a token in env and a matching header, the limiter skips.
//   3. With a token in env and a WRONG header, the limiter still fires.
//   4. With a token in env and NO header, the limiter still fires.
//
// The limiters themselves (express-rate-limit) expose a tiny contract
// we don't want to replicate here, so we import the skip-function
// source directly from the module.
import { test, describe, afterEach } from 'node:test'
import assert from 'node:assert/strict'

// The module reads process.env lazily per request, so we can flip
// PERF_BYPASS_TOKEN between tests safely.
const SAVED = process.env.PERF_BYPASS_TOKEN

afterEach(() => {
  if (SAVED === undefined) delete process.env.PERF_BYPASS_TOKEN
  else process.env.PERF_BYPASS_TOKEN = SAVED
})

// Import the limiter module and use the `skip` hook it installs on
// cartLimiter to exercise the contract without needing a real Express
// app. express-rate-limit attaches the function as `options.skip` but
// doesn't expose it; reading the module's source and replicating the
// logic would diverge. Instead we exercise it through the http path —
// spin up a tiny Express app with the real limiter and probe it.
import express from 'express'
import { cartLimiter } from '../src/middleware/rateLimit.js'

function makeApp() {
  const app = express()
  app.use('/hot', cartLimiter, (_req, res) => res.json({ ok: true }))
  return app
}

async function withServer(fn) {
  const server = await new Promise((resolve) => {
    const s = makeApp().listen(0, () => resolve(s))
  })
  try {
    const port = server.address().port
    await fn((path, headers = {}) => fetch(`http://127.0.0.1:${port}${path}`, { headers }))
  } finally {
    await new Promise((r) => server.close(r))
  }
}

async function fire(fetch, n, headers = {}) {
  const statuses = []
  for (let i = 0; i < n; i++) {
    const res = await fetch('/hot', headers)
    statuses.push(res.status)
    res.body?.cancel?.()
  }
  return statuses
}

describe('Phase 7 — cartLimiter perf-bypass header', () => {
  // cartLimiter config: windowMs=60s, limit=60. We fire 70 requests
  // in quick succession and expect at least one 429 in the no-bypass
  // path, and zero 429s when the bypass is correctly set.

  test('no PERF_BYPASS_TOKEN in env → header is inert, limiter caps at 60', async () => {
    delete process.env.PERF_BYPASS_TOKEN
    await withServer(async (fetch) => {
      // Any header value, should NOT bypass because env is unset.
      const statuses = await fire(fetch, 70, { 'x-perf-bypass': 'anything' })
      const ok = statuses.filter(s => s === 200).length
      const ratelimited = statuses.filter(s => s === 429).length
      assert.equal(ok, 60, 'exactly 60 OKs allowed by windowed limiter')
      assert.ok(ratelimited >= 10, `at least 10 429s, got ${ratelimited}`)
    })
  })

  test('PERF_BYPASS_TOKEN set + matching header → limiter skipped entirely', async () => {
    process.env.PERF_BYPASS_TOKEN = 'secret-ttl-123'
    await withServer(async (fetch) => {
      const statuses = await fire(fetch, 70, { 'x-perf-bypass': 'secret-ttl-123' })
      const ok = statuses.filter(s => s === 200).length
      const ratelimited = statuses.filter(s => s === 429).length
      assert.equal(ratelimited, 0, 'no 429s when bypass is valid')
      assert.equal(ok, 70, 'every request allowed')
    })
  })

  test('PERF_BYPASS_TOKEN set + WRONG header → limiter still fires', async () => {
    process.env.PERF_BYPASS_TOKEN = 'secret-ttl-123'
    await withServer(async (fetch) => {
      const statuses = await fire(fetch, 70, { 'x-perf-bypass': 'not-the-token' })
      const ratelimited = statuses.filter(s => s === 429).length
      assert.ok(ratelimited >= 10, `wrong token must not bypass; got ${ratelimited} 429s`)
    })
  })

  test('PERF_BYPASS_TOKEN set + NO header → limiter still fires', async () => {
    process.env.PERF_BYPASS_TOKEN = 'secret-ttl-123'
    await withServer(async (fetch) => {
      const statuses = await fire(fetch, 70)
      const ratelimited = statuses.filter(s => s === 429).length
      assert.ok(ratelimited >= 10, `missing header must not bypass; got ${ratelimited} 429s`)
    })
  })
})

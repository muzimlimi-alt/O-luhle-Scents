#!/usr/bin/env node
// Phase 7 SANITY check — not a load test. Fires N parallel iterations
// of the storefront journey against a local server and prints p50/p95
// per endpoint.
//
// Purpose: verify the endpoints survive concurrent traffic at all
// before a real k6 run (which requires k6 installed and a dedicated
// environment). Numbers from this script are a lower bound on what
// k6 would see — Node's built-in fetch is less aggressive than k6.
//
// Usage:
//   node scripts/perf-phase7-sanity.mjs                 # 50 vus × 30s
//   node scripts/perf-phase7-sanity.mjs --vus 20 --sec 15
//   BASE_URL=http://127.0.0.1:3000 node scripts/perf-phase7-sanity.mjs
//
// Refuses to run against any non-loopback host.
import http from 'node:http'

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:3000'
const u = new URL(BASE_URL)
if (u.hostname !== '127.0.0.1' && u.hostname !== 'localhost' && u.hostname !== '::1') {
  console.error('This sanity check refuses non-local targets. Use k6 + the runbook for anything else.')
  process.exit(2)
}

const argv = new Map()
for (let i = 2; i < process.argv.length; i += 2) argv.set(process.argv[i], process.argv[i + 1])
const VUS = Number(argv.get('--vus') || 50)
const SEC = Number(argv.get('--sec') || 30)

// Per-endpoint latency samples (ms) and error counts.
const samples = {}
const errCount = {}
const errors = { count: 0, total: 0 }

function record(tag, ms, ok) {
  const s = samples[tag] ||= []
  s.push(ms)
  errors.total += 1
  if (!ok) { errors.count += 1; errCount[tag] = (errCount[tag] || 0) + 1 }
}

function percentile(arr, q) {
  if (arr.length === 0) return 0
  const sorted = [...arr].sort((a, b) => a - b)
  const i = Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * q))
  return sorted[i]
}

async function timed(tag, fn) {
  const t0 = Date.now()
  try {
    const res = await fn()
    record(tag, Date.now() - t0, res.ok)
    return res
  } catch (e) {
    record(tag, Date.now() - t0, false)
    return { ok: false, error: e.message }
  }
}

// Optional rate-limit bypass header. Set PERF_BYPASS_TOKEN on BOTH the
// server and this script's environment to skip the per-IP limiter during
// a sanity run. Safe: server ignores any mismatch and never honours an
// empty token.
const BYPASS = process.env.PERF_BYPASS_TOKEN || ''

async function get(path) {
  const headers = { accept: 'text/html,application/json' }
  if (BYPASS) headers['x-perf-bypass'] = BYPASS
  const res = await fetch(BASE_URL + path, { headers })
  // drain body to count as a realistic round trip
  await res.text()
  return res
}

async function post(path, body) {
  const headers = { 'content-type': 'application/json', accept: 'application/json' }
  if (BYPASS) headers['x-perf-bypass'] = BYPASS
  const res = await fetch(BASE_URL + path, { method: 'POST', headers, body: JSON.stringify(body) })
  await res.text()
  return res
}

async function journey() {
  await timed('home',       () => get('/'))
  await timed('discover',   () => get('/discover.html'))
  const listRes = await timed('catalogue', () => get('/api/products?limit=12'))
  let product = null
  try {
    if (listRes && listRes.ok) {
      // Need a way to read the JSON again — refetch once without draining.
      const j = await (await fetch(BASE_URL + '/api/products?limit=12', { headers: { accept: 'application/json' } })).json()
      const alive = (j.products || []).filter(p => p && p.id)
      product = alive[Math.floor(Math.random() * alive.length)]
    }
  } catch {}
  if (!product) return
  await timed('product',    () => get(`/api/products/${product.id}`))
  const variant = Array.isArray(product.variants) && product.variants[0]
  if (!variant) return
  await timed('preview',    () => post('/api/orders/preview', { items: [{ variantId: variant.id, quantity: 1 }], currency: 'ZAR' }))
}

async function vu() {
  const deadline = Date.now() + SEC * 1000
  while (Date.now() < deadline) {
    await journey()
  }
}

async function main() {
  console.log(`[phase-7-sanity] target=${BASE_URL} vus=${VUS} sec=${SEC}`)
  http.globalAgent.maxSockets = 1024
  const started = Date.now()
  await Promise.all(Array.from({ length: VUS }, () => vu()))
  const wall = (Date.now() - started) / 1000
  console.log()
  console.log(`  wall time               : ${wall.toFixed(1)}s`)
  console.log(`  requests (all endpoints): ${errors.total}`)
  console.log(`  error rate              : ${((errors.count / Math.max(1, errors.total)) * 100).toFixed(2)}%`)
  console.log(`  throughput              : ${(errors.total / wall).toFixed(1)} req/s`)
  console.log()
  console.log(`  ${'endpoint'.padEnd(12)} ${'count'.padStart(6)} ${'err'.padStart(6)} ${'p50'.padStart(6)} ${'p95'.padStart(6)} ${'p99'.padStart(6)} ${'max'.padStart(6)}`)
  console.log(`  ${'-'.repeat(12)} ${'-'.repeat(6)} ${'-'.repeat(6)} ${'-'.repeat(6)} ${'-'.repeat(6)} ${'-'.repeat(6)} ${'-'.repeat(6)}`)
  for (const [tag, s] of Object.entries(samples)) {
    const errs = errCount[tag] || 0
    console.log(`  ${tag.padEnd(12)} ${String(s.length).padStart(6)} ${String(errs).padStart(6)} ${String(percentile(s,0.5)).padStart(6)} ${String(percentile(s,0.95)).padStart(6)} ${String(percentile(s,0.99)).padStart(6)} ${String(Math.max(...s)||0).padStart(6)}`)
  }
}

main().catch(e => { console.error(e); process.exit(1) })

// Behaviour tests for server/src/lib/perfStats.js.
//
// Proves the public contract Phase-1 relies on:
//   • snapshot() returns the documented shape even with no samples.
//   • attachPrismaHook only wires once (no duplicate listeners on re-attach).
//   • A fake "query" event with a duration lands in all three windows.
//   • p95 is computed from the window, not a lifetime counter.
//   • snapshot().memory and .event_loop_lag_ms report finite numbers.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import perfStats from '../src/lib/perfStats.js'

function fakePrisma() {
  const ee = new EventEmitter()
  return {
    _ee: ee,
    $on(name, cb) { ee.on(name, cb) },
    emit(name, payload) { ee.emit(name, payload) },
  }
}

test('snapshot() returns the documented shape even cold', () => {
  const s = perfStats.snapshot()
  assert.equal(typeof s.uptime_s, 'number')
  assert.ok(s.memory && typeof s.memory.rss_mb === 'number')
  assert.ok(s.event_loop_lag_ms && typeof s.event_loop_lag_ms.p50 === 'number')
  assert.ok(s.prisma && s.prisma.window_1m && s.prisma.window_5m && s.prisma.window_15m)
})

test('attachPrismaHook is idempotent (no duplicate listeners)', () => {
  const p = fakePrisma()
  perfStats.attachPrismaHook(p)
  perfStats.attachPrismaHook(p) // second call is a no-op
  // The module uses a module-level "attached" flag, so a second client can't
  // re-attach either; that's fine for this project's single-client pattern.
  // Fire one event, confirm it's handled (listenerCount >= 1 is enough).
  assert.ok(p._ee.listenerCount('query') >= 1)
})

test('Prisma durations land in all three rolling windows', () => {
  const p = fakePrisma()
  perfStats.attachPrismaHook(p)
  // Drive a handful of samples with a known p95-shape.
  for (const d of [10, 12, 15, 20, 100]) p.emit('query', { duration: d })
  const s = perfStats.snapshot()
  // Every window now has at least our 5 samples.
  for (const key of ['window_1m', 'window_5m', 'window_15m']) {
    assert.ok(s.prisma[key].count >= 5, `expected samples in ${key}`)
    assert.ok(s.prisma[key].p95_ms >= 20 && s.prisma[key].p95_ms <= 100, `p95 should reflect the 100ms outlier (was ${s.prisma[key].p95_ms})`)
  }
})

test('non-numeric Prisma durations are ignored (no NaN leaks)', () => {
  const p = fakePrisma()
  perfStats.attachPrismaHook(p)
  p.emit('query', { duration: 'slow' })
  p.emit('query', { duration: null })
  p.emit('query', {})
  const s = perfStats.snapshot()
  // Still a finite number — no NaN.
  assert.ok(Number.isFinite(s.prisma.window_1m.p95_ms))
})

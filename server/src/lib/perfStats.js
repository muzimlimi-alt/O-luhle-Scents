// Phase-1 in-process performance observability.
//
// Tracks three things the perf programme (docs/perf/codex-autonomous-prompt.md)
// needs before Phase 2 can start:
//
//   1. Event-loop lag p50 / p99 via perf_hooks.monitorEventLoopDelay. This
//      reveals whether the request thread is being blocked by sync work.
//   2. A rolling window of Prisma query timings (count + p95) at 1 min,
//      5 min, and 15 min so a slow query path shows up without having to
//      ship every log line off the box.
//   3. Process-level counters (RSS, heap, uptime, active handles).
//
// The Prisma hook is attached once from here (see attachPrismaHook) so a
// caller can wire it from the one place the client is created without
// knowing anything about this module's windowing internals.
//
// Everything is in-memory, bounded (SAMPLE_CAP per window), and read via
// GET /api/_perf/stats. No disk I/O, no round trip to any external service.
import { monitorEventLoopDelay } from 'node:perf_hooks'

// --- Event-loop lag -------------------------------------------------------
// resolution: 20ms is a sensible compromise — fine-grained enough to catch
// a 100 ms synchronous stall, coarse enough to be nearly free.
const loopHistogram = monitorEventLoopDelay({ resolution: 20 })
loopHistogram.enable()

function loopLagMs() {
  // perf_hooks reports in nanoseconds; divide to milliseconds, rounded to 1 dp.
  const toMs = (ns) => Math.round((ns / 1e6) * 10) / 10
  return {
    p50: toMs(loopHistogram.percentile(50)),
    p99: toMs(loopHistogram.percentile(99)),
    max: toMs(loopHistogram.max),
  }
}

// --- Prisma query windows -------------------------------------------------
// We keep three ring buffers: 1 minute, 5 minutes, 15 minutes. Each stores
// { t: ms, d: ms } samples. SAMPLE_CAP is the hard upper bound on memory
// a single window can grow to even under heavy traffic.
const SAMPLE_CAP = 10_000
const WINDOWS = { '1m': 60_000, '5m': 5 * 60_000, '15m': 15 * 60_000 }
const samples = { '1m': [], '5m': [], '15m': [] }

function addSample(durationMs) {
  const now = Date.now()
  for (const key of Object.keys(WINDOWS)) {
    const arr = samples[key]
    arr.push({ t: now, d: durationMs })
    if (arr.length > SAMPLE_CAP) arr.splice(0, arr.length - SAMPLE_CAP)
  }
}

function pruneWindow(key) {
  const cutoff = Date.now() - WINDOWS[key]
  const arr = samples[key]
  while (arr.length && arr[0].t < cutoff) arr.shift()
}

function p95(durations) {
  if (!durations.length) return 0
  const sorted = durations.slice().sort((a, b) => a - b)
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))
  return Math.round(sorted[idx] * 10) / 10
}

function windowStats(key) {
  pruneWindow(key)
  const ds = samples[key].map((s) => s.d)
  return { count: ds.length, p95_ms: p95(ds) }
}

// --- Prisma wiring --------------------------------------------------------
// Attach once at boot. The $on('query') hook fires for every executed query;
// we only keep the duration (ms) — no SQL, no params (which may contain
// customer data).
// Idempotent per-client (a WeakSet so test fakes get their own hook).
// Production has one Prisma singleton so this is effectively "once" there.
const hookedClients = new WeakSet()
export function attachPrismaHook(prisma) {
  if (!prisma || hookedClients.has(prisma)) return
  try {
    prisma.$on('query', (e) => {
      // Prisma 5 emits numeric `duration` in ms.
      const d = Number(e?.duration)
      if (Number.isFinite(d)) addSample(d)
    })
    hookedClients.add(prisma)
  } catch {
    // Older Prisma or a mocked client — hook is best-effort.
  }
}

// --- Public snapshot ------------------------------------------------------
export function snapshot() {
  const mem = process.memoryUsage()
  const mb = (n) => Math.round(n / (1024 * 1024) * 10) / 10
  return {
    uptime_s: Math.round(process.uptime()),
    memory: {
      rss_mb: mb(mem.rss),
      heap_used_mb: mb(mem.heapUsed),
      heap_total_mb: mb(mem.heapTotal),
      external_mb: mb(mem.external),
    },
    event_loop_lag_ms: loopLagMs(),
    // getActiveResourcesInfo returns an array of labels, length is the count.
    active_handles: (typeof process.getActiveResourcesInfo === 'function'
      ? process.getActiveResourcesInfo().length
      : null),
    prisma: {
      window_1m: windowStats('1m'),
      window_5m: windowStats('5m'),
      window_15m: windowStats('15m'),
    },
    node_version: process.version,
  }
}

export default { snapshot, attachPrismaHook }

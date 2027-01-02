// Phase 7 — storefront customer-journey load test.
//
// Journey walked by each VU (matches the codex prompt):
//   1. Home (`GET /`)
//   2. Discover (`GET /discover.html`)
//   3. Catalogue  (`GET /api/products?limit=10`)
//   4. Product detail for a real product id (`GET /api/products/:id`)
//   5. Add to cart + price preview (`POST /api/orders/preview`)
//   STOPS BEFORE `POST /api/orders` so no payment flow or order row is created.
//
// Profile:
//   ramp 0 → 50 VUs over 30 s
//   hold 50 VUs for 5 min
//   spike to 200 VUs for 2 min
//   cool down to 0
//
// Thresholds follow `docs/perf/budgets.md`:
//   storefront HTML TTFB  p95 ≤ 500 ms
//   public API            p95 ≤ 300 ms
//   POST /orders/preview  p95 ≤ 500 ms
//   error rate            < 1 %
//
// Usage — see `docs/perf/k6-runbook.md` for the full policy. Short form:
//
//   # local server (npm run dev in server/; listens on :3000)
//   k6 run tests/perf/storefront-journey.k6.js
//
//   # against a different host (NEVER without the user's written OK)
//   BASE_URL=https://staging.example.com k6 run tests/perf/storefront-journey.k6.js
//
// Outputs a JSON summary to `docs/perf/reports/k6-<date>.json` via
// `handleSummary`.

import http from 'k6/http';
import { check, sleep, group } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:3000';
const SAFETY = (__ENV.SAFETY || 'local').toLowerCase();
// Matches the server's PERF_BYPASS_TOKEN env var. Required for the
// cart/preview endpoints to survive a realistic VU count from a single
// origin IP — see Phase 7 F7.1 + docs/perf/k6-runbook.md.
const PERF_BYPASS = __ENV.PERF_BYPASS_TOKEN || '';
const BYPASS_HEADERS = PERF_BYPASS ? { 'x-perf-bypass': PERF_BYPASS } : {};

// ── Safety gate ───────────────────────────────────────────────────────────
// A bare `k6 run` hits the local server. To hit ANY other host the
// operator must set SAFETY=explicit, which is a deliberate two-key gesture
// echoed in the run banner. Prevents a paste-mistake from hitting prod.
if (!BASE_URL.startsWith('http://127.') && !BASE_URL.startsWith('http://localhost')) {
  if (SAFETY !== 'explicit') {
    throw new Error(
      `[k6 safety] BASE_URL is ${BASE_URL} but SAFETY != explicit.\n` +
      `Set SAFETY=explicit to confirm you meant to hit a non-local target.\n` +
      `Do NOT hit production without the user's written OK (see docs/perf/k6-runbook.md).`
    );
  }
}

// ── Custom metrics ────────────────────────────────────────────────────────
const errorRate = new Rate('errors');
const journeyDuration = new Trend('journey_duration_ms', true);

// ── Shape ──────────────────────────────────────────────────────────────────
export const options = {
  scenarios: {
    journey: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '30s', target: 50 },
        { duration: '5m',  target: 50 },
        { duration: '30s', target: 200 },
        { duration: '2m',  target: 200 },
        { duration: '30s', target: 0 },
      ],
      gracefulRampDown: '30s',
    },
  },
  thresholds: {
    'http_req_failed': ['rate<0.01'],
    'errors':          ['rate<0.01'],
    'http_req_duration{page:home}':       ['p(95)<500'],
    'http_req_duration{page:discover}':   ['p(95)<500'],
    'http_req_duration{api:catalogue}':   ['p(95)<300'],
    'http_req_duration{api:product}':     ['p(95)<300'],
    'http_req_duration{api:preview}':     ['p(95)<500'],
    'journey_duration_ms':                ['p(95)<3000'],
  },
  summaryTrendStats: ['min', 'avg', 'p(50)', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

// ── Helpers ───────────────────────────────────────────────────────────────
function check200(res, name) {
  const ok = check(res, { [`${name} 2xx`]: r => r.status >= 200 && r.status < 300 });
  errorRate.add(!ok);
  return ok;
}

function pickProductId(listResponse) {
  try {
    const body = listResponse.json();
    const list = Array.isArray(body.products) ? body.products : (Array.isArray(body) ? body : []);
    const alive = list.filter(p => p && p.id && p.status !== 'ARCHIVED');
    if (alive.length === 0) return null;
    return alive[Math.floor(Math.random() * alive.length)];
  } catch { return null; }
}

// ── The journey ───────────────────────────────────────────────────────────
export default function journey() {
  const t0 = Date.now();

  group('home', () => {
    const res = http.get(`${BASE_URL}/`, { tags: { page: 'home' } });
    check200(res, 'GET /');
  });
  sleep(0.5 + Math.random());

  group('discover', () => {
    const res = http.get(`${BASE_URL}/discover.html`, { tags: { page: 'discover' } });
    check200(res, 'GET /discover.html');
  });
  sleep(0.8 + Math.random());

  let product = null;
  group('catalogue', () => {
    const res = http.get(`${BASE_URL}/api/products?limit=12`, {
      tags: { api: 'catalogue' },
      headers: { accept: 'application/json' },
    });
    check200(res, 'GET /api/products');
    product = pickProductId(res);
  });
  sleep(0.5 + Math.random());

  if (!product) {
    // Catalogue empty → end this VU iteration. This happens on a fresh
    // dev DB; it's not an error.
    return;
  }

  group('product_detail', () => {
    const res = http.get(`${BASE_URL}/api/products/${product.id}`, {
      tags: { api: 'product' },
      headers: { accept: 'application/json' },
    });
    check200(res, 'GET /api/products/:id');
  });
  sleep(1 + Math.random());

  // Pick a buyable variant for the preview. If the picked product has no
  // variants, skip the preview step (still counts as a valid read-only VU).
  const variant = Array.isArray(product.variants) && product.variants.length > 0
    ? product.variants[0]
    : null;
  if (!variant) return;

  group('orders_preview', () => {
    const payload = JSON.stringify({
      items: [{ variantId: variant.id, quantity: 1 }],
      currency: 'ZAR',
    });
    const res = http.post(`${BASE_URL}/api/orders/preview`, payload, {
      tags: { api: 'preview' },
      headers: { 'content-type': 'application/json', accept: 'application/json', ...BYPASS_HEADERS },
    });
    // Preview is allowed to 400 on an unbuyable combo; we only flag 5xx
    // and 429 (rate-limit: the test should have bypassed it — 429 is a
    // misconfigured bypass token, which is a real failure signal).
    const ok = check(res, {
      'POST /api/orders/preview not 5xx': r => r.status < 500,
      'POST /api/orders/preview not 429 (bypass configured?)': r => r.status !== 429,
    });
    errorRate.add(!ok);
  });

  journeyDuration.add(Date.now() - t0);
  // STOP HERE. No POST /api/orders. No payment init. No DB writes beyond
  // whatever /api/orders/preview does (which is read-only price math).
}

// ── Reporting ─────────────────────────────────────────────────────────────
export function handleSummary(data) {
  const out = {
    stdout: textSummary(data),
  };
  // The runbook tells the operator to redirect stdout to the report file;
  // we also emit a machine-readable JSON sibling for CI use.
  out['docs/perf/reports/k6-latest.json'] = JSON.stringify(data, null, 2);
  return out;
}

// Small inline text summary (replaces importing k6/x/* which needs a custom
// build). Keeps the script self-contained.
function textSummary(data) {
  const lines = [];
  lines.push('');
  lines.push('storefront-journey k6 summary');
  lines.push('==============================');
  const m = data.metrics;
  const p = (k, sub = 'p(95)') => (m[k] && m[k].values ? Math.round(m[k].values[sub] || 0) : '—');
  lines.push(`  http_req_duration (overall)  p50=${p('http_req_duration','p(50)')}ms  p95=${p('http_req_duration')}ms  p99=${p('http_req_duration','p(99)')}ms`);
  lines.push(`  http_req_failed  rate=${((m.http_req_failed?.values?.rate||0)*100).toFixed(2)}%`);
  lines.push(`  errors           rate=${((m.errors?.values?.rate||0)*100).toFixed(2)}%`);
  lines.push(`  journey_duration p95=${p('journey_duration_ms')}ms`);
  lines.push(`  iterations       count=${m.iterations?.values?.count ?? '—'}`);
  lines.push(`  vus_max          ${m.vus_max?.values?.max ?? '—'}`);
  lines.push('');
  return lines.join('\n');
}

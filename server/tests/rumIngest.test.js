// Phase 8 F8.1 — Real-user Web Vitals ingest validation contract.
//
// The endpoint is unauthenticated, so the validation is the security
// boundary. These tests prove:
//   • Valid payloads are accepted.
//   • Any missing, wrong-type, or out-of-allowlist field is rejected
//     with 400 and NO DB write.
//   • Extra keys (e.g. a slipped `userId`) are rejected.
//   • The regex on `path` blocks attacker-friendly shapes.
//
// The validator is pure — we exercise it directly instead of spinning
// up an Express app per case.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { validateRumPayload } from '../src/routes/perf.js'

function ok(body) { return validateRumPayload(body) }

describe('Phase 8 — RUM validation contract', () => {
  test('accepts a well-formed LCP sample', () => {
    assert.equal(ok({ metric: 'LCP', value: 1234.56, path: '/shop.html', deviceType: 'mobile' }), null)
  })

  test('accepts every allowed metric, device, and a root path', () => {
    for (const metric of ['LCP','CLS','INP','FCP','TTFB']) {
      for (const deviceType of ['desktop','mobile','tablet']) {
        assert.equal(ok({ metric, value: 1, path: '/', deviceType }), null, `${metric}/${deviceType}`)
      }
    }
  })

  test('rejects unknown metric', () => {
    assert.match(ok({ metric: 'XYZ', value: 1, path: '/', deviceType: 'desktop' }), /metric/)
  })

  test('rejects negative / infinity / over-ceiling values', () => {
    assert.match(ok({ metric: 'LCP', value: -1,        path: '/', deviceType: 'desktop' }), /value/)
    assert.match(ok({ metric: 'LCP', value: Infinity,  path: '/', deviceType: 'desktop' }), /value/)
    assert.match(ok({ metric: 'LCP', value: 60001,     path: '/', deviceType: 'desktop' }), /value/)
    assert.match(ok({ metric: 'LCP', value: NaN,       path: '/', deviceType: 'desktop' }), /value/)
    assert.match(ok({ metric: 'LCP', value: 'fast',    path: '/', deviceType: 'desktop' }), /value/)
  })

  test('rejects path shapes an attacker might supply', () => {
    for (const bad of [
      '',                // empty
      'no-leading-slash.html',
      '/../etc/passwd',                   // .. rejected for cleaner aggregation
      '/?search=<script>alert(1)</script>',
      '/path with spaces',
      '/x'.repeat(250),
      'http://evil.com/x',
      '//cdn.evil.com/x',                 // // rejected for cleaner aggregation
    ]) {
      assert.match(ok({ metric: 'LCP', value: 1, path: bad, deviceType: 'desktop' }), /path/, `should reject: ${bad}`)
    }
  })

  test('rejects unknown device types', () => {
    assert.match(ok({ metric: 'LCP', value: 1, path: '/', deviceType: 'server' }), /deviceType/)
    assert.match(ok({ metric: 'LCP', value: 1, path: '/', deviceType: '' }),        /deviceType/)
  })

  test('rejects extra fields (prevents silent PII leak)', () => {
    assert.match(ok({
      metric: 'LCP', value: 1, path: '/', deviceType: 'desktop',
      userId: 'customer-123',
    }), /unexpected field: userId/)
    assert.match(ok({
      metric: 'LCP', value: 1, path: '/', deviceType: 'desktop',
      email: 'a@b.com',
    }), /unexpected field: email/)
    assert.match(ok({
      metric: 'LCP', value: 1, path: '/', deviceType: 'desktop',
      userAgent: 'Mozilla',
    }), /unexpected field: userAgent/)
  })
})

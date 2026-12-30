// Structured per-request access log — Phase 1 observability.
//
// One JSON line per completed request to stdout so Render's log stream
// picks it up without any extra transport. The line is intentionally
// minimal and SAFE:
//
//   method, route (template, not URL), status, duration_ms, bytes_out,
//   user_id (only if authed — pulled off req.user if an auth middleware
//   populated it), ip (the client IP from `trust proxy`).
//
// Deliberately NOT logged:
//   - Request URL (would include query strings that may hold tokens,
//     coupon codes, reset tokens).
//   - Request body (would include passwords, PII, payment data).
//   - Response body.
//   - Authorization/cookie headers.
//
// Route template: Express fills `req.route.path` after the handler runs,
// which gives `/products/:id` instead of `/products/abc123`. If no route
// matched (404), the template falls back to `(unmatched)` so a crawler
// probing /wp-login.php doesn't show up as 10,000 different "routes".
import { performance } from 'node:perf_hooks'

export function requestLog() {
  return function (req, res, next) {
    const started = performance.now()

    // `res.on('finish')` fires once the response is fully flushed; this is
    // the only safe moment to read both the status and the byte count.
    res.on('finish', () => {
      const durationMs = Math.round((performance.now() - started) * 10) / 10
      const route = req.route?.path
        ? `${req.baseUrl || ''}${req.route.path}`
        : '(unmatched)'
      const line = {
        t: new Date().toISOString(),
        m: req.method,
        r: route,
        s: res.statusCode,
        d_ms: durationMs,
        b: Number(res.getHeader('Content-Length')) || 0,
        u: req.user?.id || null,
        ip: req.ip || null,
      }
      // One JSON line, one stdout write. Deliberately not using console.log
      // — it formats arguments, we want a raw structured record.
      process.stdout.write(JSON.stringify(line) + '\n')
    })

    next()
  }
}

export default requestLog

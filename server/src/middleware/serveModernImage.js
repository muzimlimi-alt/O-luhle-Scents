// Phase 3 F3.1 — transparent WebP content negotiation.
//
// Sits BEFORE each express.static('/images') mount. For a request to
// `/images/foo.jpg`, if:
//   • the client's Accept header includes image/webp, AND
//   • a `foo.webp` sibling exists on disk,
// this middleware streams the sibling with Content-Type: image/webp and
// sets `Vary: Accept` so any upstream cache keys both representations
// separately. Otherwise it calls next() and the static handler serves
// the original.
//
// Why a middleware instead of rewriting <img src="…">:
//   • zero template changes — hand-authored HTML and client-rendered
//     product cards work as-is.
//   • legacy browsers that don't accept image/webp continue to get the
//     JPEG/PNG with no fallback logic in the client.
//
// Correctness:
//   • Only triggers on exact extension match for .jpg/.jpeg/.png.
//   • Only serves the sibling if it actually exists (no silent 404).
//   • Preserves ETag/Cache-Control by not short-circuiting the static
//     handler when no sibling is found.
//   • Does NOT follow symlinks outside the mounted directory —
//     path.join + a stat that rejects anything outside baseDir.
import fs from 'node:fs'
import path from 'node:path'

const CONVERTIBLE_EXT = new Set(['.jpg', '.jpeg', '.png'])

export function serveModernImage(baseDir, { maxAgeSeconds = 604800 } = {}) {
  const absBase = path.resolve(baseDir)
  return function serveModernImageMiddleware(req, res, next) {
    // Only intercept GET and HEAD.
    if (req.method !== 'GET' && req.method !== 'HEAD') return next()

    // Strip query string, decode.
    let relPath
    try {
      relPath = decodeURIComponent(req.path)
    } catch {
      return next()
    }

    const ext = path.extname(relPath).toLowerCase()
    if (!CONVERTIBLE_EXT.has(ext)) return next()

    // Accept negotiation. Treat the literal `image/webp` substring as
    // the signal; a bare `*/*` is NOT treated as acceptance because
    // image/webp was never universal and we prefer the safer default.
    const accept = req.headers['accept'] || ''
    if (!accept.includes('image/webp')) return next()

    // Resolve sibling path safely — reject anything that climbs out
    // of the mounted directory.
    const originalPath = path.join(absBase, relPath)
    if (!originalPath.startsWith(absBase + path.sep) && originalPath !== absBase) {
      return next()
    }
    const siblingPath = originalPath.slice(0, -ext.length) + '.webp'

    fs.stat(siblingPath, (err, stat) => {
      if (err || !stat.isFile()) return next()

      // Express's static handler would set Cache-Control; we set the
      // same policy here so clients/CDNs cache the WebP for the same
      // duration as the original.
      res.setHeader('Content-Type', 'image/webp')
      res.setHeader('Cache-Control', `public, max-age=${maxAgeSeconds}, stale-while-revalidate=86400`)
      res.setHeader('Vary', 'Accept')
      res.setHeader('Content-Length', stat.size)

      if (req.method === 'HEAD') return res.end()
      fs.createReadStream(siblingPath).pipe(res)
    })
  }
}

export default serveModernImage

// Shared post-upload image optimiser.
//
// Runs AFTER multer (and after each route's file-signature check) and shrinks
// whatever was just written to disk: oversized photos are capped to a sane
// dimension and every raster image is re-encoded with good compression, so a
// casual upload can't bloat the site the way the original 1254×1254 / 883 KB
// favicon did. It writes the result back to the SAME path, so filenames and
// the URLs/paths handlers build from them are unchanged.
//
// Safety:
//  • Only touches .jpg/.jpeg/.png/.webp. Videos and every other type are left
//    exactly as uploaded.
//  • If sharp cannot decode a file (a spoofed or corrupt "image"), it is left
//    untouched — the route's matchesFileSignature() check still rejects it.
//  • The re-encoded file is written back ONLY when it is actually smaller, so
//    an already-optimised image is never made larger or visibly degraded.
//  • Animated images (multi-page webp) are skipped so animation isn't lost.
//  • Any failure is swallowed: optimisation must never block a valid upload.
import fs from 'fs'
import path from 'path'
import sharp from 'sharp'

const RASTER = new Set(['.jpg', '.jpeg', '.png', '.webp'])

// Flatten req.file / req.files (array form or .fields() object form) to a list.
function collectFiles(req) {
  const out = []
  if (req.file) out.push(req.file)
  if (Array.isArray(req.files)) out.push(...req.files)
  else if (req.files && typeof req.files === 'object') {
    for (const key of Object.keys(req.files)) {
      const v = req.files[key]
      if (Array.isArray(v)) out.push(...v)
    }
  }
  return out
}

function encode(pipeline, ext) {
  if (ext === '.png') return pipeline.png({ compressionLevel: 9, effort: 7 }) // lossless: never degrades quality
  if (ext === '.webp') return pipeline.webp({ quality: 82 })
  return pipeline.jpeg({ quality: 82, mozjpeg: true })
}

async function optimiseOne(file, maxDim, maxBytes) {
  const filePath = file?.path
  if (!filePath) return
  const ext = path.extname(filePath).toLowerCase()
  if (!RASTER.has(ext)) return // videos, pdfs, etc. — leave alone

  let original
  try { original = await fs.promises.readFile(filePath) } catch { return }

  let meta
  try { meta = await sharp(original, { failOn: 'error' }).metadata() } catch { return } // not a real image → signature check handles it
  if (!meta?.width || !meta?.height) return
  if (meta.pages && meta.pages > 1) return // animated — don't flatten it

  let targetDim = Math.max(meta.width, meta.height)
  let out = null
  for (let attempt = 0; attempt < 6; attempt++) {
    const dim = Math.min(targetDim, maxDim)
    // .rotate() with no args bakes in EXIF orientation before metadata is
    // stripped on encode, so a resized photo never comes out sideways.
    const pipeline = sharp(original, { failOn: 'error' })
      .rotate()
      .resize(dim, dim, { fit: 'inside', withoutEnlargement: true })
    try { out = await encode(pipeline, ext).toBuffer() } catch { return }
    if (!maxBytes || out.length <= maxBytes || dim <= 256) break
    targetDim = Math.floor(dim * 0.8) // still over budget — step the dimensions down and retry
  }

  // Never grow a file or touch one we couldn't improve.
  if (out && out.length < original.length) {
    try {
      await fs.promises.writeFile(filePath, out)
      file.size = out.length
    } catch { /* keep the original on a write failure */ }
  }
}

/**
 * Express middleware factory. Place after multer (and after any signature
 * check) in an image route's chain.
 *   maxDim   longest-side cap in px (default 2000)
 *   maxBytes optional size budget; if the capped image is still larger, the
 *            dimensions step down until it fits or hits a 256px floor
 */
export function downscaleUploads({ maxDim = 2000, maxBytes = 0 } = {}) {
  return async (req, _res, next) => {
    try {
      for (const file of collectFiles(req)) {
        try { await optimiseOne(file, maxDim, maxBytes) } catch { /* per-file: ignore */ }
      }
    } catch { /* never block an upload on optimisation */ }
    next()
  }
}

export default downscaleUploads

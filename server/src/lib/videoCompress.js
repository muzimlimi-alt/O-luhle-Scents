// Shared post-upload video optimiser.
//
// Companion to imageDownscale.js — runs AFTER multer (and any route's
// file-signature check) and transcodes whatever MP4/WebM/MOV was just written
// to disk through ffmpeg so that a 30 MB phone video doesn't get served at
// upload size as a sign-in background. It writes the result back to the SAME
// path, so the stored URL (from the route) is unchanged.
//
// What it does on a video:
//  • Caps the longest side at maxDim px (default 1920), preserving aspect.
//  • Re-encodes to H.264 (mp4/mov) or VP9 (webm) with CRF 28 — visually fine
//    for muted-looping background use and much smaller than phone-camera
//    output (typically 60-85% smaller).
//  • Strips audio (-an). These background clips always play muted anyway.
//  • Moves MOOV atom to the start (+faststart) so the clip can start playing
//    before the whole file has downloaded.
//
// Safety:
//  • Only .mp4/.mov/.webm. Everything else is left exactly as uploaded.
//  • If ffmpeg fails or produces a file that is not actually smaller, the
//    original is kept untouched — upload never fails because of this step.
//  • A hard timeout (default 90 s) kills a runaway transcode and keeps
//    the request thread free.
//  • Any failure is swallowed: optimisation must never block a valid upload.
import fs from 'fs'
import path from 'path'
import { spawn } from 'child_process'
import os from 'os'
import ffmpegPath from 'ffmpeg-static'

const VIDEO = new Set(['.mp4', '.webm', '.mov'])

// Flatten req.file / req.files to a list — same contract as imageDownscale.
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

// H.264 or VP9 by extension; everything is capped at maxDim (longest side).
// -movflags +faststart only applies to MP4/MOV; the VP9 branch uses the
// WebM container.
function ffmpegArgs(inputPath, outputPath, ext, maxDim) {
  const base = ['-y', '-hide_banner', '-loglevel', 'error', '-i', inputPath]
  // scale=if-larger-than-maxDim(longest-side), keep aspect, force even dims.
  const scale = `scale='if(gt(iw,ih),min(iw,${maxDim}),-2)':'if(gt(iw,ih),-2,min(ih,${maxDim}))'`
  const common = ['-vf', scale, '-an']
  if (ext === '.webm') {
    return [...base, ...common, '-c:v', 'libvpx-vp9', '-crf', '32', '-b:v', '0', '-row-mt', '1', outputPath]
  }
  // mp4 / mov → H.264 in MP4 container
  return [...base, ...common, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', outputPath]
}

function runFfmpeg(args, timeoutMs) {
  return new Promise((resolve) => {
    const proc = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    proc.stderr.on('data', (d) => { if (stderr.length < 4000) stderr += d.toString() })
    const killer = setTimeout(() => { try { proc.kill('SIGKILL') } catch { /* already dead */ } }, timeoutMs)
    proc.on('error', () => { clearTimeout(killer); resolve({ ok: false, stderr }) })
    proc.on('exit', (code) => { clearTimeout(killer); resolve({ ok: code === 0, stderr }) })
  })
}

async function optimiseOne(file, maxDim, timeoutMs) {
  const filePath = file?.path
  if (!filePath) return
  const ext = path.extname(filePath).toLowerCase()
  if (!VIDEO.has(ext)) return
  if (!ffmpegPath) return // ffmpeg-static missing at runtime — leave original alone

  let originalSize = 0
  try { originalSize = (await fs.promises.stat(filePath)).size } catch { return }
  if (originalSize < 256 * 1024) return // tiny clip — skip, saving won't matter

  const outputPath = path.join(os.tmpdir(), `vc-${process.pid}-${Date.now()}${ext === '.mov' ? '.mp4' : ext}`)
  const { ok } = await runFfmpeg(ffmpegArgs(filePath, outputPath, ext, maxDim), timeoutMs)
  if (!ok) { try { fs.unlinkSync(outputPath) } catch { /* ignore */ }; return }

  let newSize = 0
  try { newSize = fs.statSync(outputPath).size } catch { return }

  // Only overwrite if we actually improved things; keep a small safety margin.
  if (newSize > 0 && newSize < originalSize * 0.95) {
    try {
      await fs.promises.copyFile(outputPath, filePath)
      file.size = newSize
    } catch { /* keep the original on a write failure */ }
  }
  try { fs.unlinkSync(outputPath) } catch { /* ignore */ }
}

/**
 * Express middleware factory. Place after multer (and after any signature
 * check) in a route's chain, alongside downscaleUploads().
 *   maxDim     longest-side cap in px (default 1920)
 *   timeoutMs  max ffmpeg wall time per video (default 90s)
 */
export function compressUploads({ maxDim = 1920, timeoutMs = 90_000 } = {}) {
  return async (req, _res, next) => {
    try {
      for (const file of collectFiles(req)) {
        try { await optimiseOne(file, maxDim, timeoutMs) } catch { /* per-file: ignore */ }
      }
    } catch { /* never block an upload on optimisation */ }
    next()
  }
}

export default compressUploads

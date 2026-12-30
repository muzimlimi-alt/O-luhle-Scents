// Behaviour tests for server/src/lib/videoCompress.js.
//
// These use the real ffmpeg binary that ffmpeg-static ships (same one that
// ships to production), with tiny synthesized clips, to prove:
//  • A roomy source gets smaller after transcoding.
//  • Non-video files are left exactly as uploaded.
//  • A tiny clip is skipped (not bothered with transcoding overhead).
//  • When ffmpeg can't decode a file (spoofed bytes), the original is kept.
//
// They do not block other test runs: each case uses its own temp dir and
// cleans up after itself; failures are reported as `assert` errors.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { spawnSync } from 'node:child_process'
import ffmpegPath from 'ffmpeg-static'
import { compressUploads } from '../src/lib/videoCompress.js'

function makeTmpDir(label) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `vc-test-${label}-`))
}

function run(mw, files) {
  const req = Array.isArray(files) ? { files } : { file: files }
  return new Promise((resolve, reject) => mw(req, {}, (err) => (err ? reject(err) : resolve())))
}

// Synthesize a raw-ish mp4 with ffmpeg so we don't need a fixture file.
// Longer duration and larger resolution makes the "it got smaller" assert
// reliable even with ffmpeg's efficient output.
function synthesizeMp4(dest, { seconds = 6, width = 1280, height = 720 } = {}) {
  const args = ['-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', `testsrc=size=${width}x${height}:rate=30`,
    '-t', String(seconds), '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '18', '-pix_fmt', 'yuv420p',
    dest]
  const r = spawnSync(ffmpegPath, args)
  if (r.status !== 0) throw new Error('synth failed: ' + r.stderr?.toString()?.slice(0, 400))
}

test('shrinks a roomy mp4', async () => {
  const dir = makeTmpDir('mp4')
  const p = path.join(dir, 'clip.mp4')
  synthesizeMp4(p, { seconds: 6, width: 1920, height: 1080 })
  const before = fs.statSync(p).size
  assert.ok(before > 300 * 1024, `source should be >300KB; was ${before}`)
  const file = { path: p, size: before }
  await run(compressUploads({ maxDim: 1280, timeoutMs: 60_000 }), file)
  const after = fs.statSync(p).size
  assert.ok(after < before, `expected shrink; before=${before} after=${after}`)
  assert.equal(file.size, after, 'file.size should be updated to the new on-disk size')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('leaves a non-video file alone', async () => {
  const dir = makeTmpDir('nonvideo')
  const p = path.join(dir, 'photo.jpg')
  const bytes = Buffer.alloc(900 * 1024, 0xAA) // not a real jpeg; wrong extension would be caught earlier by signature check
  fs.writeFileSync(p, bytes)
  const before = fs.statSync(p).size
  await run(compressUploads({ maxDim: 1280 }), { path: p, size: before })
  assert.equal(fs.statSync(p).size, before, 'non-video file should be untouched')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('skips a tiny clip (below the size floor)', async () => {
  const dir = makeTmpDir('tiny')
  const p = path.join(dir, 'tiny.mp4')
  // Under 256 KB floor → should not be re-encoded even if ffmpeg could.
  fs.writeFileSync(p, Buffer.alloc(100 * 1024, 0))
  const before = fs.statSync(p).size
  await run(compressUploads({ maxDim: 1280 }), { path: p, size: before })
  assert.equal(fs.statSync(p).size, before, 'tiny clip should be left alone')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('keeps the original when ffmpeg cannot decode it', async () => {
  const dir = makeTmpDir('spoof')
  const p = path.join(dir, 'spoofed.mp4')
  // Not a real MP4 — random bytes with the .mp4 extension.
  fs.writeFileSync(p, Buffer.alloc(900 * 1024, 0x7F))
  const before = fs.statSync(p).size
  await run(compressUploads({ maxDim: 1280, timeoutMs: 15_000 }), { path: p, size: before })
  assert.equal(fs.statSync(p).size, before, 'original should be kept when transcode fails')
  fs.rmSync(dir, { recursive: true, force: true })
})

test('handles an array req.files (fields form)', async () => {
  const dir = makeTmpDir('fields')
  const p1 = path.join(dir, 'a.mp4')
  const p2 = path.join(dir, 'b.mp4')
  synthesizeMp4(p1, { seconds: 4, width: 1280, height: 720 })
  synthesizeMp4(p2, { seconds: 4, width: 1280, height: 720 })
  const b1 = fs.statSync(p1).size, b2 = fs.statSync(p2).size
  await run(compressUploads({ maxDim: 640, timeoutMs: 60_000 }), [{ path: p1, size: b1 }, { path: p2, size: b2 }])
  assert.ok(fs.statSync(p1).size < b1, 'first video should shrink')
  assert.ok(fs.statSync(p2).size < b2, 'second video should shrink')
  fs.rmSync(dir, { recursive: true, force: true })
})

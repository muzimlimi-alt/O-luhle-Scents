// Behaviour of the shared post-upload image optimiser (src/lib/imageDownscale.js).
import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'

const { downscaleUploads } = await import('../src/lib/imageDownscale.js')

let dir
const p = (name) => path.join(dir, name)
const sizeOf = (f) => fs.statSync(f).size
const dimsOf = async (f) => { const m = await sharp(fs.readFileSync(f)).metadata(); return { w: m.width, h: m.height } }
// Drive the middleware with a req carrying the given multer-style file list.
const run = (files, opts) => new Promise((resolve, reject) => {
  const req = files.length === 1 ? { file: files[0] } : { files }
  downscaleUploads(opts)(req, {}, (err) => (err ? reject(err) : resolve(req)))
})
const fileObj = (name, mimetype) => ({ path: p(name), filename: name, mimetype, size: sizeOf(p(name)) })

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'toca-downscale-'))
  // A large, detailed photo-like JPEG (noise so it doesn't compress to nothing).
  const noise = Buffer.alloc(4000 * 3000 * 3)
  for (let i = 0; i < noise.length; i++) noise[i] = (i * 2654435761) & 0xff
  await sharp(noise, { raw: { width: 4000, height: 3000, channels: 3 } }).jpeg({ quality: 100 }).toFile(p('big.jpg'))
  // A big PNG with alpha (the favicon-style bloat case), poorly compressed.
  await sharp({ create: { width: 1600, height: 1600, channels: 4, background: { r: 200, g: 160, b: 40, alpha: 1 } } })
    .composite([{ input: Buffer.from(`<svg><circle cx="800" cy="800" r="600" fill="#fff"/></svg>`), top: 0, left: 0 }])
    .png({ compressionLevel: 0 }).toFile(p('logo.png'))
  // An already-small, already-optimised JPEG — must be left exactly as-is.
  await sharp({ create: { width: 300, height: 300, channels: 3, background: { r: 10, g: 20, b: 30 } } })
    .jpeg({ quality: 70 }).toFile(p('tiny.jpg'))
  // A "video" and a spoofed image — neither is a decodable raster, both must be untouched.
  fs.writeFileSync(p('clip.mp4'), Buffer.from('\x00\x00\x00\x18ftypmp42 not really a video'))
  fs.writeFileSync(p('fake.png'), Buffer.from('<html>this is not a png</html>'))
})

after(() => { try { fs.rmSync(dir, { recursive: true, force: true }) } catch {} })

describe('downscaleUploads', () => {
  test('caps an oversized JPEG to maxDim and shrinks the file', async () => {
    const before = sizeOf(p('big.jpg'))
    const f = fileObj('big.jpg', 'image/jpeg')
    await run([f], { maxDim: 2000 })
    const after = await dimsOf(p('big.jpg'))
    assert.equal(Math.max(after.w, after.h), 2000, 'longest side capped to 2000')
    assert.ok(sizeOf(p('big.jpg')) < before, 'file is smaller')
    assert.equal(f.size, sizeOf(p('big.jpg')), 'file.size updated to new bytes')
  })

  test('recompresses a bloated PNG even without resizing (under the cap)', async () => {
    const before = sizeOf(p('logo.png'))
    await run([fileObj('logo.png', 'image/png')], { maxDim: 2048 })
    const after = await dimsOf(p('logo.png'))
    assert.equal(Math.max(after.w, after.h), 1600, 'dimensions unchanged (already under cap)')
    assert.ok(sizeOf(p('logo.png')) < before, `recompressed smaller (${before} -> ${sizeOf(p('logo.png'))})`)
    assert.ok(after.w === 1600 && after.h === 1600)
  })

  test('never enlarges an already-small, optimised image', async () => {
    const before = fs.readFileSync(p('tiny.jpg'))
    await run([fileObj('tiny.jpg', 'image/jpeg')], { maxDim: 2000 })
    assert.ok(sizeOf(p('tiny.jpg')) <= before.length, 'not made bigger')
  })

  test('leaves a video file completely untouched', async () => {
    const before = fs.readFileSync(p('clip.mp4'))
    await run([fileObj('clip.mp4', 'video/mp4')], { maxDim: 2000 })
    assert.deepEqual(fs.readFileSync(p('clip.mp4')), before, 'mp4 bytes unchanged')
  })

  test('leaves an undecodable (spoofed) image for the signature check', async () => {
    const before = fs.readFileSync(p('fake.png'))
    await run([fileObj('fake.png', 'image/png')], { maxDim: 2000 })
    assert.deepEqual(fs.readFileSync(p('fake.png')), before, 'spoofed .png bytes unchanged')
  })

  test('maxBytes budget forces further downscaling', async () => {
    // Rebuild a fresh big jpeg so this test is independent of the first.
    const noise = Buffer.alloc(3000 * 3000 * 3)
    for (let i = 0; i < noise.length; i++) noise[i] = (i * 40503) & 0xff
    await sharp(noise, { raw: { width: 3000, height: 3000, channels: 3 } }).jpeg({ quality: 100 }).toFile(p('budget.jpg'))
    await run([fileObj('budget.jpg', 'image/jpeg')], { maxDim: 2000, maxBytes: 120 * 1024 })
    assert.ok(sizeOf(p('budget.jpg')) <= 120 * 1024, `within budget (${sizeOf(p('budget.jpg'))} bytes)`)
    const d = await dimsOf(p('budget.jpg'))
    assert.ok(Math.max(d.w, d.h) < 2000, 'dimensions stepped below the cap to meet the budget')
  })

  test('handles an array of mixed files in one request', async () => {
    await sharp({ create: { width: 2500, height: 2500, channels: 3, background: { r: 90, g: 90, b: 90 } } }).jpeg({ quality: 100 }).toFile(p('m1.jpg'))
    const vid = Buffer.from('\x00\x00\x00\x18ftypisom clip two')
    fs.writeFileSync(p('m2.mp4'), vid)
    await run([fileObj('m1.jpg', 'image/jpeg'), fileObj('m2.mp4', 'video/mp4')], { maxDim: 1500 })
    assert.equal(Math.max((await dimsOf(p('m1.jpg'))).w, (await dimsOf(p('m1.jpg'))).h), 1500, 'image in array capped')
    assert.deepEqual(fs.readFileSync(p('m2.mp4')), vid, 'video in array untouched')
  })

  // Phase 3 F3.2 — the downscaler also writes a WebP sibling alongside
  // JPEG/PNG uploads so the serveModernImage middleware can prefer it.
  // Uses a smooth gradient — photo-like content that WebP compresses better
  // than JPEG, so the "only write if smaller" guard is satisfied.
  test('writes a webp sibling for a JPEG upload', async () => {
    const w = 2000, h = 2000
    const pixels = Buffer.alloc(w * h * 3)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 3
        pixels[i]     = Math.floor(255 * (x / w))               // smooth R gradient
        pixels[i + 1] = Math.floor(255 * (y / h))               // smooth G gradient
        pixels[i + 2] = Math.floor(255 * ((x + y) / (w + h)))   // smooth B gradient
      }
    }
    await sharp(pixels, { raw: { width: w, height: h, channels: 3 } }).jpeg({ quality: 100 }).toFile(p('sibling.jpg'))

    await run([fileObj('sibling.jpg', 'image/jpeg')], { maxDim: 2000 })

    assert.ok(fs.existsSync(p('sibling.jpg')), 'original JPEG preserved')
    assert.ok(fs.existsSync(p('sibling.webp')), 'webp sibling written')

    const jpegBytes = sizeOf(p('sibling.jpg'))
    const webpBytes = sizeOf(p('sibling.webp'))
    assert.ok(webpBytes < jpegBytes, `webp smaller than JPEG (${webpBytes} < ${jpegBytes})`)

    // Sibling has the SAME dimensions as the final original — never mismatched.
    const [oDim, sDim] = await Promise.all([dimsOf(p('sibling.jpg')), dimsOf(p('sibling.webp'))])
    assert.deepEqual(sDim, oDim, 'sibling dimensions match the final original')
  })

  test('skips the webp sibling when WebP would be larger than the JPEG', async () => {
    // Pure noise: JPEG compresses it better than WebP. The downscaler must
    // NOT write a sibling that would waste space. (The "only if smaller"
    // guard protects us here.)
    const noise = Buffer.alloc(2000 * 2000 * 3)
    for (let i = 0; i < noise.length; i++) noise[i] = (i * 12345) & 0xff
    await sharp(noise, { raw: { width: 2000, height: 2000, channels: 3 } }).jpeg({ quality: 100 }).toFile(p('noise-sibling.jpg'))

    await run([fileObj('noise-sibling.jpg', 'image/jpeg')], { maxDim: 2000 })

    assert.ok(fs.existsSync(p('noise-sibling.jpg')), 'original JPEG preserved')
    assert.ok(!fs.existsSync(p('noise-sibling.webp')), 'no WebP sibling written when WebP would be bigger')
  })

  test('writes a webp sibling for a PNG upload', async () => {
    await sharp({ create: { width: 1200, height: 1200, channels: 4, background: { r: 180, g: 140, b: 60, alpha: 1 } } })
      .composite([{ input: Buffer.from(`<svg><circle cx="600" cy="600" r="500" fill="#fff"/></svg>`), top: 0, left: 0 }])
      .png({ compressionLevel: 0 }).toFile(p('png-sibling.png'))

    await run([fileObj('png-sibling.png', 'image/png')], { maxDim: 2048 })

    assert.ok(fs.existsSync(p('png-sibling.webp')), 'webp sibling written for PNG upload')
    assert.ok(sizeOf(p('png-sibling.webp')) < sizeOf(p('png-sibling.png')), 'webp smaller than PNG')
  })

  test('does not write a sibling when the input is already WebP', async () => {
    await sharp({ create: { width: 800, height: 800, channels: 3, background: { r: 60, g: 60, b: 60 } } })
      .webp({ quality: 85 }).toFile(p('already.webp'))

    await run([fileObj('already.webp', 'image/webp')], { maxDim: 2000 })

    // Only the original exists — no sibling for a webp input.
    const files = fs.readdirSync(dir).filter(f => f.startsWith('already'))
    assert.deepEqual(files, ['already.webp'], 'no sibling for a WebP input')
  })

  test('does not write a sibling for a video upload', async () => {
    const before = fs.readdirSync(dir).filter(f => f.startsWith('clip'))
    await run([fileObj('clip.mp4', 'video/mp4')], { maxDim: 2000 })
    const after = fs.readdirSync(dir).filter(f => f.startsWith('clip'))
    assert.deepEqual(after, before, 'no files added for a video upload')
  })
})

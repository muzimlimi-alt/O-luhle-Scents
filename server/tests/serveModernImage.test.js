// Behaviour tests for server/src/middleware/serveModernImage.js.
//
// Phase 3 F3.1 proves the content-negotiation contract:
//   • Accept includes image/webp AND sibling exists → serve the sibling
//     with Content-Type: image/webp and Vary: Accept.
//   • Accept lacks image/webp (older client) → next() called, static
//     handler serves the original JPEG/PNG.
//   • Sibling missing → next() called, static handler serves the
//     original.
//   • Extensions other than .jpg/.jpeg/.png are ignored (webp, svg, mp4).
//   • Path-traversal attempts are rejected (next called, no sibling read).
//   • HEAD request returns headers without a body.
import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import express from 'express'

import { serveModernImage } from '../src/middleware/serveModernImage.js'

let dir
let server
let baseUrl
const p = (name) => path.join(dir, name)

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'toca-webp-mw-'))
  // One JPEG with a WebP sibling.
  fs.writeFileSync(p('photo.jpg'), Buffer.from('FAKE-JPEG-BODY-A' .repeat(80)))
  fs.writeFileSync(p('photo.webp'), Buffer.from('FAKE-WEBP-BODY' .repeat(40)))
  // One JPEG without a sibling.
  fs.writeFileSync(p('solo.jpg'), Buffer.from('FAKE-JPEG-BODY-B' .repeat(80)))
  // One PNG with a sibling.
  fs.writeFileSync(p('logo.png'), Buffer.from('FAKE-PNG-BODY' .repeat(70)))
  fs.writeFileSync(p('logo.webp'), Buffer.from('FAKE-PNG-WEBP' .repeat(60)))
  // A WebP that must NOT be intercepted (ext isn't in the convertible set).
  fs.writeFileSync(p('already.webp'), Buffer.from('ALREADY-WEBP' .repeat(50)))
  // An SVG and video to confirm no interception.
  fs.writeFileSync(p('icon.svg'), Buffer.from('<svg/>'))

  const app = express()
  app.use(serveModernImage(dir))
  // Stand-in for express.static — just echoes a marker so tests can tell
  // whether next() was called or the middleware short-circuited.
  app.use((req, res) => {
    res.setHeader('x-fallback', '1')
    res.end('fallback:' + req.path)
  })

  server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s))
  })
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  await new Promise((r) => server.close(r))
  try { fs.rmSync(dir, { recursive: true, force: true }) } catch {}
})

async function fetchHead(pathPart, accept) {
  const res = await fetch(baseUrl + pathPart, { headers: accept ? { accept } : {} })
  const bodyBuf = Buffer.from(await res.arrayBuffer())
  return { status: res.status, headers: Object.fromEntries(res.headers), body: bodyBuf }
}

describe('serveModernImage', () => {
  test('intercepts /photo.jpg with Accept: image/webp → serves the sibling', async () => {
    const r = await fetchHead('/photo.jpg', 'image/webp,image/avif,*/*')
    assert.equal(r.status, 200)
    assert.equal(r.headers['content-type'], 'image/webp')
    assert.equal(r.headers['vary'], 'Accept')
    // Sibling body is NOT the original body.
    assert.equal(r.headers['x-fallback'], undefined, 'did not fall through to static')
    assert.ok(r.body.toString().startsWith('FAKE-WEBP-BODY'), 'webp body was served')
  })

  test('falls through when Accept does not include image/webp', async () => {
    const r = await fetchHead('/photo.jpg', 'image/jpeg,*/*;q=0.5')
    assert.equal(r.status, 200)
    assert.equal(r.headers['x-fallback'], '1', 'static handler called')
    assert.equal(r.body.toString(), 'fallback:/photo.jpg')
  })

  test('falls through when no sibling exists', async () => {
    const r = await fetchHead('/solo.jpg', 'image/webp,*/*')
    assert.equal(r.headers['x-fallback'], '1', 'static handler called when no sibling')
    assert.equal(r.body.toString(), 'fallback:/solo.jpg')
  })

  test('intercepts /logo.png just like JPEG', async () => {
    const r = await fetchHead('/logo.png', 'image/webp,*/*')
    assert.equal(r.headers['content-type'], 'image/webp')
    assert.ok(r.body.toString().startsWith('FAKE-PNG-WEBP'), 'PNG\'s webp sibling served')
  })

  test('does not intercept a .webp request itself', async () => {
    const r = await fetchHead('/already.webp', 'image/webp,*/*')
    assert.equal(r.headers['x-fallback'], '1', 'webp URL passes through to static')
  })

  test('does not intercept a .svg request', async () => {
    const r = await fetchHead('/icon.svg', 'image/webp,*/*')
    assert.equal(r.headers['x-fallback'], '1', 'non-raster extension passes through')
  })

  test('HEAD /photo.jpg with Accept: image/webp → headers only, no body', async () => {
    const res = await fetch(baseUrl + '/photo.jpg', { method: 'HEAD', headers: { accept: 'image/webp' } })
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('content-type'), 'image/webp')
    assert.equal(res.headers.get('vary'), 'Accept')
    const body = await res.text()
    assert.equal(body, '')
  })

  test('path traversal attempt is refused (falls through to static)', async () => {
    const r = await fetchHead('/..%2F..%2Fsecret.jpg', 'image/webp,*/*')
    // Middleware refuses to serve anything outside baseDir → next().
    // Static handler then also 200s a fallback marker. The important bit
    // is that NO webp body is served from outside baseDir.
    assert.notEqual(r.headers['content-type'], 'image/webp')
  })

  test('sets a Cache-Control header on the WebP response', async () => {
    const r = await fetchHead('/photo.jpg', 'image/webp,*/*')
    assert.ok(/public,\s*max-age=\d+/.test(r.headers['cache-control']), 'public, max-age=... present')
  })
})

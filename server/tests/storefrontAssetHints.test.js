// Static-HTML assertions for the Phase-4 invariants.
//
// The actual edits live in the repo; the test reads them back and asserts
// the Phase-4 contract so a future edit cannot silently reintroduce a
// render-blocking script, drop the font preconnect, or bring back the
// @import in style.css.
//
// Runs in the same test runner as everything else, so CI catches any
// regression without a separate Lighthouse pass.
import { test, describe, before } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import url from 'node:url'

const __dirname = path.dirname(url.fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '..', '..')

let STOREFRONT_PAGES = []
let STYLE_CSS = ''

before(async () => {
  const entries = await fs.readdir(REPO_ROOT, { withFileTypes: true })
  for (const e of entries) {
    if (!e.isFile() || !e.name.endsWith('.html')) continue
    const text = await fs.readFile(path.join(REPO_ROOT, e.name), 'utf8')
    if (text.includes('href="css/style.css"')) {
      STOREFRONT_PAGES.push({ name: e.name, text })
    }
  }
  STYLE_CSS = await fs.readFile(path.join(REPO_ROOT, 'css', 'style.css'), 'utf8')
})

describe('Phase 4 storefront asset hints', () => {
  test('no storefront page has a render-blocking <script src="js/...">', () => {
    const offenders = []
    for (const { name, text } of STOREFRONT_PAGES) {
      const re = /<script\b[^>]*\bsrc="js\/[^"]+"[^>]*>/g
      for (const m of text.matchAll(re)) {
        const tag = m[0]
        const deferred = /\bdefer\b/.test(tag)
        const isAsync  = /\basync\b/.test(tag)
        const isModule = /type="module"/.test(tag)
        if (!deferred && !isAsync && !isModule) {
          offenders.push(`${name}: ${tag.slice(0, 80)}`)
        }
      }
    }
    assert.deepEqual(offenders, [], `storefront scripts must be deferred, async, or module-type`)
  })

  test('every storefront page has Google Fonts preconnect hints', () => {
    const missing = STOREFRONT_PAGES.filter(p =>
      !(/<link\s+rel="preconnect"\s+href="https:\/\/fonts\.googleapis\.com"/.test(p.text))
      || !(/<link\s+rel="preconnect"\s+href="https:\/\/fonts\.gstatic\.com"\s+crossorigin/.test(p.text))
    ).map(p => p.name)
    assert.deepEqual(missing, [], `preconnect hints missing on ${missing.length} page(s)`)
  })

  test('every storefront page fetches Google Fonts via <link>, not @import', () => {
    const missing = STOREFRONT_PAGES.filter(p =>
      !/<link\s+rel="stylesheet"\s+href="https:\/\/fonts\.googleapis\.com\/css2/.test(p.text)
    ).map(p => p.name)
    assert.deepEqual(missing, [], `font <link> missing on ${missing.length} page(s)`)
  })

  test('css/style.css does NOT @import Google Fonts', () => {
    const hasImport = /@import\s+url\(['"]https:\/\/fonts\.googleapis\.com/.test(STYLE_CSS)
    assert.equal(hasImport, false, 'style.css must not @import fonts')
  })

  test('micro-interactions.css is non-render-blocking when present', () => {
    const offenders = []
    for (const { name, text } of STOREFRONT_PAGES) {
      const line = text.match(/<link\s[^>]*href="css\/micro-interactions\.css"[^>]*>/)
      if (!line) continue
      const tag = line[0]
      const nonBlocking = /media="print"/.test(tag) && /onload="this\.media='all'"/.test(tag)
      if (!nonBlocking) offenders.push(`${name}: ${tag.slice(0, 80)}`)
    }
    assert.deepEqual(offenders, [], `micro-interactions.css must be loaded media="print" onload=…`)
  })
})

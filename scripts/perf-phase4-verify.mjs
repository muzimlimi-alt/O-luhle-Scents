#!/usr/bin/env node
// Phase 4 verifier — reads every storefront HTML and prints a table of
// render-blocking assets per page. Exits non-zero if any page regresses
// the Phase-4 invariants:
//
//   1. No `<script src="js/...">` without `defer` or `type="module"`.
//   2. Google Fonts are loaded via `<link>` (not `@import`).
//   3. `css/micro-interactions.css` is either absent from the page
//      or loaded with `media="print" onload="this.media='all'"`.
//
// Intended to be wired into CI (and called ad-hoc on this branch).
import fs from 'node:fs/promises'
import path from 'node:path'
import url from 'node:url'

const __dirname = path.dirname(url.fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '..')

function countBlockingScripts(html) {
  // match every <script src="js/...">; count those without defer/async/type=module
  const re = /<script\b[^>]*\bsrc="js\/[^"]+"[^>]*>/g
  let count = 0
  const offenders = []
  for (const m of html.matchAll(re)) {
    const tag = m[0]
    const isDeferred = /\bdefer\b/.test(tag)
    const isAsync    = /\basync\b/.test(tag)
    const isModule   = /type="module"/.test(tag)
    if (!isDeferred && !isAsync && !isModule) {
      count += 1
      const src = tag.match(/src="(js\/[^"]+)"/)?.[1]
      offenders.push(src)
    }
  }
  return { count, offenders }
}

function countBlockingStylesheets(html) {
  // Count every <link rel="stylesheet" ...> whose media is NOT "print" and
  // whose onload does NOT flip it. Google Fonts external stylesheet is
  // always render-blocking (browsers deliberately block on it).
  const re = /<link\b[^>]*\brel="stylesheet"[^>]*>/g
  let count = 0
  for (const m of html.matchAll(re)) {
    const tag = m[0]
    if (/media="print"/.test(tag) && /onload="this\.media='all'"/.test(tag)) continue
    count += 1
  }
  return count
}

function hasFontImport(cssText) {
  return /@import\s+url\(['"]https:\/\/fonts\.googleapis\.com/.test(cssText)
}

function hasFontPreconnect(html) {
  return /<link\s+rel="preconnect"\s+href="https:\/\/fonts\.googleapis\.com"/.test(html)
      && /<link\s+rel="preconnect"\s+href="https:\/\/fonts\.gstatic\.com"\s+crossorigin/.test(html)
}

function microInteractionsBlocking(html) {
  const line = html.match(/<link\s[^>]*href="css\/micro-interactions\.css"[^>]*>/)
  if (!line) return null // not used on this page
  const tag = line[0]
  return !(/media="print"/.test(tag) && /onload="this\.media='all'"/.test(tag))
}

async function main() {
  const entries = await fs.readdir(REPO_ROOT, { withFileTypes: true })
  const pages = entries
    .filter(e => e.isFile() && e.name.endsWith('.html'))
    .map(e => path.join(REPO_ROOT, e.name))

  let fails = 0
  const rows = []
  for (const p of pages) {
    const text = await fs.readFile(p, 'utf8')
    if (!text.includes('href="css/style.css"')) continue // admin / non-storefront
    const scripts = countBlockingScripts(text)
    const styles  = countBlockingStylesheets(text)
    const miBlock = microInteractionsBlocking(text)
    const preconnect = hasFontPreconnect(text)
    const regressions = []
    if (scripts.count > 0) { regressions.push(`${scripts.count} blocking js`); fails++ }
    if (miBlock === true)  { regressions.push('micro-interactions blocking'); fails++ }
    if (!preconnect)       { regressions.push('no font preconnect'); fails++ }
    rows.push({
      page: path.basename(p),
      blocking_js: scripts.count,
      blocking_css: styles,
      micro_nonblock: miBlock === null ? '—' : (miBlock ? 'NO' : 'yes'),
      preconnect: preconnect ? 'yes' : 'NO',
      notes: regressions.join('; '),
    })
  }

  const cssText = await fs.readFile(path.join(REPO_ROOT, 'css', 'style.css'), 'utf8')
  const fontImport = hasFontImport(cssText)
  if (fontImport) fails++

  // Print
  const w1 = Math.max(...rows.map(r => r.page.length), 20)
  console.log(`${'Page'.padEnd(w1)}  js  css  micro-nb  preconn  notes`)
  console.log(`${'-'.repeat(w1)}  --  ---  --------  -------  -----`)
  for (const r of rows) {
    console.log(`${r.page.padEnd(w1)}  ${String(r.blocking_js).padStart(2)}  ${String(r.blocking_css).padStart(3)}  ${r.micro_nonblock.padStart(8)}  ${r.preconnect.padStart(7)}  ${r.notes}`)
  }
  console.log()
  console.log(`  Storefront pages audited          : ${rows.length}`)
  console.log(`  style.css still imports fonts?    : ${fontImport ? 'YES (regression)' : 'no'}`)
  console.log(`  Regressions                       : ${fails}`)
  if (fails > 0) process.exit(1)
}

main().catch((e) => { console.error(e); process.exit(2) })

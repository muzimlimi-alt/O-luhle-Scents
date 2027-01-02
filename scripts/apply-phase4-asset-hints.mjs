#!/usr/bin/env node
// Phase 4 one-shot — apply three mechanical edits to every storefront HTML:
//
//   F4.1  Every `<script src="js/*">` gets `defer`.
//   F4.2  Preconnect hints + direct font stylesheet link added to <head>.
//   F4.3  `css/micro-interactions.css` loaded non-render-blocking via
//         media="print" onload="this.media='all'" + <noscript> fallback.
//
// Idempotent — re-running produces zero diff. Safe to run in CI.
// Skips any .html that does not look like a storefront page (no
// `css/style.css` reference) so admin-dashboard HTML is left alone.
import fs from 'node:fs/promises'
import path from 'node:path'
import url from 'node:url'

const __dirname = path.dirname(url.fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '..')

const FONT_HREF = 'https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,300;0,400;0,500;0,600;0,700;1,300;1,400;1,500&family=Outfit:wght@200;300;400;500;600;700&display=swap'

// Exactly one preconnect/link block. Injecting the same block multiple times
// would duplicate requests — we key off this literal to stay idempotent.
const FONT_BLOCK = `
  <!-- Phase 4 F4.2 — preconnect + parallel font fetch. The old @import
       in style.css serialised three round trips to Google; this hoists
       the stylesheet alongside style.css so they download in parallel. -->
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="${FONT_HREF}">`

// Marker that says "this file has already been processed by Phase-4."
const PHASE4_MARKER = 'Phase 4 F4.2'

const args = new Set(process.argv.slice(2))
const DRY = args.has('--dry-run')

async function listStorefrontHtml() {
  const entries = await fs.readdir(REPO_ROOT, { withFileTypes: true })
  const out = []
  for (const e of entries) {
    if (!e.isFile() || !e.name.endsWith('.html')) continue
    const full = path.join(REPO_ROOT, e.name)
    const text = await fs.readFile(full, 'utf8')
    // Heuristic: storefront pages all link css/style.css.
    if (text.includes('href="css/style.css"')) out.push({ full, text })
  }
  return out
}

function addDeferToStorefrontScripts(text) {
  // Only touch <script src="js/...js"> — leave module scripts with explicit
  // attributes, inline scripts, and vendor CDN scripts alone.
  return text.replace(/<script\s+src="(js\/[^"]+\.js)"(\s*)><\/script>/g, (m, src) => {
    return `<script src="${src}" defer></script>`
  })
}

function addFontBlock(text) {
  if (text.includes(PHASE4_MARKER)) return text // idempotent
  // Insert the font block immediately after `<link rel="stylesheet"
  // href="css/style.css">` so the fetch goes out alongside the site CSS.
  return text.replace(
    /(\s*<link rel="stylesheet" href="css\/style\.css">)/,
    (m) => m + FONT_BLOCK,
  )
}

function deferMicroInteractionsCss(text) {
  // Replace the one line, if present.
  const SRC = '<link rel="stylesheet" href="css/micro-interactions.css">'
  const REPLACEMENT =
    '<link rel="stylesheet" href="css/micro-interactions.css" media="print" onload="this.media=\'all\'">' +
    '\n  <noscript><link rel="stylesheet" href="css/micro-interactions.css"></noscript>'
  if (!text.includes(SRC)) return text
  // If already non-blocking (idempotency) skip.
  if (text.includes('media="print" onload="this.media=\'all\'"')) return text
  return text.replace(SRC, REPLACEMENT)
}

async function processOne({ full, text }) {
  const before = text
  let next = text
  next = addDeferToStorefrontScripts(next)
  next = addFontBlock(next)
  next = deferMicroInteractionsCss(next)
  if (next === before) {
    return { path: full, changed: false }
  }
  if (!DRY) await fs.writeFile(full, next, 'utf8')
  return { path: full, changed: true }
}

async function stripImportFromStyleCss() {
  const p = path.join(REPO_ROOT, 'css', 'style.css')
  const text = await fs.readFile(p, 'utf8')
  // Remove ONE line that starts with `@import url('https://fonts.googleapis.com…`
  const IMPORT = /^@import url\('https:\/\/fonts\.googleapis\.com[^\n]*\);\s*\n?/m
  if (!IMPORT.test(text)) return { path: p, changed: false }
  const next = text.replace(IMPORT,
    '/* Fonts moved to HTML <link> tags (Phase 4 F4.2) — parallel with style.css instead of serialised after it. */\n',
  )
  if (!DRY) await fs.writeFile(p, next, 'utf8')
  return { path: p, changed: true }
}

async function main() {
  console.log(`[phase-4] dry-run: ${DRY}`)
  const pages = await listStorefrontHtml()
  console.log(`[phase-4] storefront pages matched: ${pages.length}`)
  const changed = []
  for (const page of pages) {
    const r = await processOne(page)
    if (r.changed) changed.push(r.path)
  }
  const css = await stripImportFromStyleCss()
  console.log()
  console.log(`  HTML changed   : ${changed.length}`)
  console.log(`  style.css      : ${css.changed ? 'updated' : 'already clean'}`)
  for (const p of changed) console.log(`    - ${path.relative(REPO_ROOT, p)}`)
  if (css.changed) console.log(`    - ${path.relative(REPO_ROOT, css.path)}`)
}

main().catch((e) => { console.error(e); process.exit(1) })

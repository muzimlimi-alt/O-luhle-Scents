#!/usr/bin/env node
// Phase 8 F8.1 — add <script type="module" src="js/rum.js"></script>
// to every storefront HTML page that loads css/style.css. Idempotent.
//
// The script is module-type (deferred by default) and loads
// js/rum.js which conditionally imports the vendored web-vitals
// module. Safe to re-run; zero diff on second invocation.
import fs from 'node:fs/promises'
import path from 'node:path'
import url from 'node:url'

const __dirname = path.dirname(url.fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '..')

const RUM_TAG = '<script type="module" src="js/rum.js"></script>'
const RUM_MARKER = 'js/rum.js'

const args = new Set(process.argv.slice(2))
const DRY = args.has('--dry-run')

async function main() {
  const entries = await fs.readdir(REPO_ROOT, { withFileTypes: true })
  const changed = []
  for (const e of entries) {
    if (!e.isFile() || !e.name.endsWith('.html')) continue
    const full = path.join(REPO_ROOT, e.name)
    const text = await fs.readFile(full, 'utf8')
    if (!text.includes('href="css/style.css"')) continue
    if (text.includes(RUM_MARKER)) continue

    // Insert as the LAST <script> in the footer block, so it runs
    // after app.js/features.js have already done their DCL work.
    // Strategy: drop in before </body>.
    const next = text.replace(
      /(\s*)<\/body>/,
      (m, indent) => `${indent}<!-- Phase 8 F8.1 — Real-user Core Web Vitals beacon (sampled 25%, PII-free) -->\n${indent}${RUM_TAG}\n</body>`,
    )
    if (next === text) continue
    if (!DRY) await fs.writeFile(full, next, 'utf8')
    changed.push(e.name)
  }
  console.log(`[phase-8-rum] dry-run=${DRY}  changed=${changed.length}`)
  for (const f of changed) console.log(`  - ${f}`)
}

main().catch((e) => { console.error(e); process.exit(1) })

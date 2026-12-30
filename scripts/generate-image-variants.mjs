#!/usr/bin/env node
// Phase 3 F3.1 — walks /images/ recursively, writes a `.webp` sibling next
// to each JPEG or PNG when the WebP is genuinely smaller. Idempotent:
// re-running it only rewrites a sibling whose mtime is older than the
// original's. Safe to commit the output; safe to run in CI.
//
// Usage:
//   node scripts/generate-image-variants.mjs                 # convert
//   node scripts/generate-image-variants.mjs --dry-run       # only report
//   node scripts/generate-image-variants.mjs --report-only   # alias
//   node scripts/generate-image-variants.mjs --root <dir>    # override /images
import fs from 'node:fs/promises'
import path from 'node:path'
import url from 'node:url'
import { createRequire } from 'node:module'

const __dirname = path.dirname(url.fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '..')

// sharp is installed under server/node_modules. Reach for it via a
// require() rooted at server/ so this script works no matter which cwd
// it is invoked from.
const serverRequire = createRequire(path.join(REPO_ROOT, 'server', 'package.json'))
const sharp = serverRequire('sharp')

const args = new Set(process.argv.slice(2))
const DRY = args.has('--dry-run') || args.has('--report-only')
let ROOT = path.join(REPO_ROOT, 'images')
const rootIdx = process.argv.indexOf('--root')
if (rootIdx !== -1 && process.argv[rootIdx + 1]) {
  ROOT = path.resolve(process.argv[rootIdx + 1])
}

const CONVERTIBLE = new Set(['.jpg', '.jpeg', '.png'])
const QUALITY = 80

async function* walk(dir) {
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch (e) {
    if (e.code === 'ENOENT') return
    throw e
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      // Skip the admin `uploads/` subfolder if it lives under /images/ —
      // those get handled at upload time by imageDownscale.js (F3.2).
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
      yield* walk(full)
    } else if (entry.isFile()) {
      yield full
    }
  }
}

function siblingPath(p) {
  const ext = path.extname(p)
  return p.slice(0, -ext.length) + '.webp'
}

async function needsRebuild(original, sibling) {
  try {
    const [o, s] = await Promise.all([fs.stat(original), fs.stat(sibling)])
    // Rebuild if the original is newer than the sibling (by 1s margin).
    return o.mtimeMs > s.mtimeMs + 1000
  } catch {
    return true // sibling is missing
  }
}

async function convertOne(p) {
  const sibling = siblingPath(p)
  if (!(await needsRebuild(p, sibling))) {
    return { path: p, action: 'up-to-date', before: 0, after: 0 }
  }
  const beforeStat = await fs.stat(p)
  let meta
  try {
    meta = await sharp(p, { failOn: 'error' }).metadata()
  } catch {
    return { path: p, action: 'skip-undecodable', before: beforeStat.size, after: 0 }
  }
  // Animated inputs can't be flattened without data loss — leave them.
  if (meta.pages && meta.pages > 1) {
    return { path: p, action: 'skip-animated', before: beforeStat.size, after: 0 }
  }

  let buf
  try {
    buf = await sharp(p, { failOn: 'error' })
      .rotate()
      .webp({ quality: QUALITY, effort: 4 })
      .toBuffer()
  } catch (e) {
    return { path: p, action: 'skip-encode-fail', before: beforeStat.size, after: 0 }
  }

  if (buf.length >= beforeStat.size) {
    // WebP came out larger than the original — don't bother.
    return { path: p, action: 'skip-not-smaller', before: beforeStat.size, after: buf.length }
  }

  if (!DRY) await fs.writeFile(sibling, buf)
  return { path: p, action: DRY ? 'would-write' : 'written', before: beforeStat.size, after: buf.length }
}

async function main() {
  console.log(`[variant-gen] root = ${path.relative(REPO_ROOT, ROOT)}`)
  console.log(`[variant-gen] dry  = ${DRY}`)
  const rows = []
  for await (const p of walk(ROOT)) {
    const ext = path.extname(p).toLowerCase()
    if (!CONVERTIBLE.has(ext)) continue
    try {
      rows.push(await convertOne(p))
    } catch (e) {
      rows.push({ path: p, action: 'error:' + (e.code || e.message), before: 0, after: 0 })
    }
  }

  const written = rows.filter(r => r.action === 'written' || r.action === 'would-write')
  const uptodate = rows.filter(r => r.action === 'up-to-date')
  const skipped = rows.filter(r => r.action.startsWith('skip'))
  const errors = rows.filter(r => r.action.startsWith('error'))

  const totalBefore = written.reduce((s, r) => s + r.before, 0)
  const totalAfter  = written.reduce((s, r) => s + r.after, 0)
  const pct = totalBefore > 0 ? Math.round(((totalBefore - totalAfter) / totalBefore) * 100) : 0

  console.log()
  console.log(`  written/would-write : ${written.length}`)
  console.log(`  already up-to-date  : ${uptodate.length}`)
  console.log(`  skipped             : ${skipped.length}`)
  console.log(`  errors              : ${errors.length}`)
  console.log()
  console.log(`  bytes before        : ${totalBefore.toLocaleString()}`)
  console.log(`  bytes after         : ${totalAfter.toLocaleString()}`)
  console.log(`  saving              : ${(totalBefore - totalAfter).toLocaleString()}  (-${pct}%)`)
  if (written.length > 0) {
    const biggest = [...written].sort((a, b) => (b.before - b.after) - (a.before - a.after))[0]
    console.log(`  largest single save : ${(biggest.before - biggest.after).toLocaleString()} bytes on ${path.relative(REPO_ROOT, biggest.path)}`)
  }
  if (errors.length > 0) {
    console.log()
    console.log(`  errors:`)
    for (const e of errors) console.log(`    - ${path.relative(REPO_ROOT, e.path)} :: ${e.action}`)
  }
}

main().catch((e) => { console.error(e); process.exit(1) })

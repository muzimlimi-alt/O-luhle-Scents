// Central resolver for runtime-writable data directories (uploads, invoices,
// reports and admin-uploaded images).
//
// Locally these live under the repository root, exactly as before, so nothing
// changes in development. In a hosted environment whose filesystem is wiped on
// every deploy (e.g. Render), set DATA_ROOT to a mounted persistent disk
// (e.g. /var/data) and every write target below moves onto that disk while the
// git-shipped static assets keep being served from the repo root.
import path from 'path'
import fs from 'fs'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// server/src/lib -> repository root (matches the historical `../../../` writes).
const REPO_ROOT = path.join(__dirname, '../../../')

export const DATA_ROOT = process.env.DATA_ROOT
  ? path.resolve(process.env.DATA_ROOT)
  : REPO_ROOT

/** Absolute path to a runtime data directory/file, rooted at DATA_ROOT. */
export function dataDir(...segments) {
  return path.join(DATA_ROOT, ...segments)
}

/** Ensure a data directory exists (recursively) and return its absolute path. */
export function ensureDataDir(...segments) {
  const dir = dataDir(...segments)
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
  return dir
}

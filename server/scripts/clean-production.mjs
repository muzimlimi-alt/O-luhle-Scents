#!/usr/bin/env node
/*
 * clean-production.mjs — prepare a database for a clean production launch.
 *
 * Empties the TRANSACTIONAL / TEST / CUSTOMER tables while PRESERVING the
 * catalogue, configuration and site content you have built (products,
 * collections, categories, gift-set composition, global settings, shipping /
 * tax config, promotions & coupons, legal policies, the Scent Journal,
 * homepage/merchandising content, newsletter campaigns, testimonials, the
 * accounting chart of accounts, and your admin users).
 *
 * It uses DELETE (not TRUNCATE) so foreign keys with ON DELETE SET NULL are
 * honoured — e.g. a kept testimonial written by a deleted customer simply has
 * its customer link nulled instead of being removed. Deletion order is
 * resolved automatically by retrying until every listed table is empty.
 *
 * SAFETY:
 *   - Dry run by default: prints the plan and row counts, changes nothing.
 *   - Pass --yes to actually delete.
 *   - Reads the target from DATABASE_URL. ALWAYS run it against a CLONE or the
 *     fresh Render database first and eyeball the "KEPT" counts before trusting
 *     it against anything you care about. Never point it at the live dev DB.
 *
 * Usage:
 *   DATABASE_URL="postgresql://…/renderdb" node scripts/clean-production.mjs          # dry run
 *   DATABASE_URL="postgresql://…/renderdb" node scripts/clean-production.mjs --yes    # execute
 */
import { PrismaClient } from '@prisma/client'

// ── Tables to EMPTY (transactional / test / customer-generated) ──────────────
// Edit this list if your definition of "clean start" differs. Anything NOT
// listed here is preserved.
const WIPE = [
  // Customer accounts & anything personal
  'customers', 'addresses', 'consent_records', 'data_subject_requests',
  'admin_sessions', 'subscribers',
  // Orders & fulfilment
  'orders', 'order_items', 'return_items', 'exchange_requests', 'refunds',
  'logistics_events', 'quotes', 'quote_items',
  // Payments & invoices
  'payments', 'payment_status_history', 'invoices',
  // Purchasing (supplier-side transactions; suppliers themselves are kept)
  'purchases', 'purchase_items', 'supplier_payments',
  // Accounting transactions (chart of accounts / fiscal periods / bank
  // accounts / budgets are kept as configuration)
  'journals', 'journal_lines', 'bank_transactions', 'payment_milestones',
  'expenses', 'assets', 'depreciation_entries', 'approval_requests',
  // Inventory movement (current stock levels in `inventory` are kept)
  'inventory_reservations', 'inventory_logs',
  // Marketing / storefront activity
  'promotion_usages', 'product_reviews',
  'wishlists', 'wishlist_items', 'wishlist_shares', 'back_in_stock_alerts',
  'customer_events',
  // Operational logs & import history
  'notifications', 'audit_logs', 'webhook_logs',
  'catalogue_imports', 'extracted_products',
]

const execute = process.argv.includes('--yes')
const url = process.env.DATABASE_URL
if (!url) { console.error('DATABASE_URL is not set.'); process.exit(1) }

// Show where we are pointing — without leaking the password.
const safeTarget = url.replace(/:\/\/([^:@/]+)(:[^@/]+)?@/, '://$1:***@')
console.log(`\nTarget: ${safeTarget}`)
console.log(execute ? 'Mode:   EXECUTE (rows will be deleted)\n' : 'Mode:   DRY RUN (no changes)\n')

const prisma = new PrismaClient({ datasources: { db: { url } } })

async function allTables() {
  const rows = await prisma.$queryRawUnsafe(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations' ORDER BY tablename`
  )
  return rows.map(r => r.tablename)
}

async function count(table) {
  const r = await prisma.$queryRawUnsafe(`SELECT COUNT(*)::int AS n FROM "${table}"`)
  return r[0].n
}

async function main() {
  const tables = await allTables()
  const wipeSet = new Set(WIPE)
  const unknown = WIPE.filter(t => !tables.includes(t))
  if (unknown.length) {
    console.error(`These WIPE tables do not exist in the database — check the schema/migration:\n  ${unknown.join(', ')}\n`)
    process.exit(1)
  }

  // Deletion with automatic ordering: retry tables that fail on a foreign-key
  // dependency until no further progress is possible.
  if (execute) {
    let remaining = [...WIPE]
    let pass = 0
    while (remaining.length) {
      pass++
      const stillBlocked = []
      let deletedThisPass = 0
      for (const t of remaining) {
        try {
          const n = await prisma.$executeRawUnsafe(`DELETE FROM "${t}"`)
          deletedThisPass += n
        } catch (e) {
          stillBlocked.push(t)
        }
      }
      if (stillBlocked.length === remaining.length && deletedThisPass === 0) {
        console.error(`\nCould not empty these tables (a preserved table may reference them with ON DELETE RESTRICT):\n  ${stillBlocked.join(', ')}`)
        console.error('Resolve the dependency or move the referencing table into WIPE, then re-run.')
        process.exit(1)
      }
      remaining = stillBlocked
    }
    console.log(`Deletion complete in ${pass} pass(es).\n`)
  }

  // Report: show every table, flagged WIPED or KEPT, with its current row count.
  const report = []
  for (const t of tables) report.push({ table: t, rows: await count(t), kind: wipeSet.has(t) ? 'WIPE' : 'KEEP' })

  const pad = (s, n) => String(s).padEnd(n)
  console.log(`${pad('TABLE', 34)}${pad('KIND', 6)}ROWS`)
  console.log('─'.repeat(50))
  for (const r of report.filter(r => r.kind === 'KEEP')) console.log(`${pad(r.table, 34)}${pad('keep', 6)}${r.rows}`)
  console.log('─'.repeat(50))
  for (const r of report.filter(r => r.kind === 'WIPE')) console.log(`${pad(r.table, 34)}${pad('wipe', 6)}${r.rows}`)

  if (!execute) {
    console.log('\nDry run only — nothing was changed. Re-run with --yes to delete the "wipe" tables.')
  } else {
    const leftovers = report.filter(r => r.kind === 'WIPE' && r.rows > 0)
    if (leftovers.length) console.log(`\nWARNING: these wipe tables still have rows: ${leftovers.map(r => r.table).join(', ')}`)
    const keptEmpty = report.filter(r => r.kind === 'KEEP' && r.rows === 0)
    if (keptEmpty.length) console.log(`\nNote: these KEPT tables are empty (expected if you never populated them): ${keptEmpty.map(r => r.table).join(', ')}`)
    console.log('\nDone. Verify the KEPT counts above look right (catalogue, settings, content).')
  }
}

main()
  .catch(e => { console.error(e); process.exit(1) })
  .finally(() => prisma.$disconnect())

import path from 'path'
import { readFile } from 'fs/promises'
import { fileURLToPath } from 'url'
import dotenv from 'dotenv'
import express from 'express'
import cors from 'cors'
import compression from 'compression'
import { serveModernImage } from './middleware/serveModernImage.js'
import cron from 'node-cron'
import prisma from './lib/prisma.js'
import { DATA_ROOT, dataDir } from './lib/paths.js'
import { sweepExpiredReservations } from './lib/inventoryService.js'
import { sendPaymentReminders } from './lib/paymentReminderService.js'
import { runRetentionSweep, purgeExpiredAdminSessions, purgeOldPerfRumSamples } from './lib/retentionService.js'
import authRoutes from './routes/auth.js'
import productRoutes from './routes/products.js'
import orderRoutes from './routes/orders.js'
import webhookRoutes from './routes/webhooks.js'
import categoryRoutes from './routes/categories.js'
import adminRoutes from './routes/admin.js'
import adminOpsRoutes from './routes/admin_ops.js'
import adminPaymentsRoutes from './routes/admin_payments.js'
import adminFinanceRoutes from './routes/admin_finance.js'
import adminBankingRoutes from './routes/admin_banking.js'
import adminExpensesRoutes from './routes/admin_expenses.js'
import adminAssetsRoutes from './routes/admin_assets.js'
import adminBudgetsRoutes from './routes/admin_budgets.js'
import adminApprovalsRoutes from './routes/admin_approvals.js'
import adminSarsRoutes from './routes/admin_sars.js'
import analyticsRoutes from './routes/analytics.js'
import customerEventRoutes from './routes/customerEvents.js'
import trackingRoutes from './routes/tracking.js'
import quoteRoutes from './routes/quotes.js'
import settingsRoutes from './routes/settings.js'
import cartRoutes from './routes/cart.js'
import newsletterRoutes from './routes/newsletter.js'
import customerRoutes from './routes/customers.js'
import contactRoutes from './routes/contact.js'
import testimonialsRoutes from './routes/testimonials.js'
import privacyRoutes from './routes/privacy.js'
import adminPrivacyRoutes from './routes/admin_privacy.js'
import collectionsRoutes from './routes/admin_collections.js'
import adminCatalogueRoutes from './routes/admin_catalogue.js'
import campaignRoutes from './routes/campaigns.js'
import reviewRoutes from './routes/reviews.js'
import wishlistRoutes from './routes/wishlist.js'
import policyRoutes from './routes/policies.js'
import adminPolicyRoutes from './routes/admin_policies.js'
import backInStockRoutes from './routes/backInStock.js'
import scentProfileRoutes from './routes/scentProfile.js'
import bundleRoutes from './routes/bundles.js'
import journalRoutes from './routes/journal.js'
import adminShippingRoutes from './routes/admin_shipping.js'
import adminTcgRoutes from './routes/admin_tcg.js'
import adminBobgoRoutes from './routes/admin_bobgo.js'
import adminAramexRoutes from './routes/admin_aramex.js'
import tcgWebhookRoutes from './routes/tcg_webhooks.js'
import bobgoWebhookRoutes from './routes/bobgo_webhooks.js'
import promotionRoutes from './routes/promotions.js'
import merchandisingRoutes from './routes/merchandising.js'
import scentDiscoveryRoutes from './routes/scentDiscovery.js'
import perfRoutes from './routes/perf.js'
import { requestLog } from './middleware/requestLog.js'
import { requireRole, requireAdmin } from './middleware/auth.js'

import { errorHandler } from './middleware/errorHandler.js'
import { createSeoRouter, notFoundHandler, urlNormalizer, apiNoIndex } from './seo/pages.js'
import { applySiteIcon, getSiteIconUrl } from './lib/siteIcon.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.join(__dirname, '../../')

// Load .env relative to this file
dotenv.config({ path: path.join(__dirname, '../.env') })

// Ignore EPIPE errors on stdout/stderr when running as background service
process.stdout?.on('error', (err) => { if (err.code === 'EPIPE') return })
process.stderr?.on('error', (err) => { if (err.code === 'EPIPE') return })

const app = express()
const PORT = process.env.PORT || 3000

// Trust exactly one reverse-proxy hop (Azure App Service / nginx in
// production, or a dev tunnel like ngrok when TRUST_PROXY is explicitly set)
// so req.ip resolves the real client IP instead of the proxy's. Without
// this, Express ignores X-Forwarded-For and req.ip falls back to the raw
// TCP peer — which for anything arriving through a tunnel is the tunnel
// agent's own loopback address, not the real client. That silently broke
// PayFast's ITN IP allowlist in webhooks.js in this exact sandbox setup: a
// genuine, correctly-signed PayFast notification was rejected as "not a
// PayFast IP" because req.ip resolved to ::1, and the payment was lost with
// no Payment row ever created (see AuditLog PAYFAST_CHECKOUT_INITIATED with
// no matching Payment for order OSC-100047).
//
// Gating purely on NODE_ENV==='production' misses this: a dev/sandbox server
// with no real proxy in front (bare `node index.js`, port reachable
// directly) must NOT trust X-Forwarded-For, since a raw client fully
// controls that header and could spoof req.ip into PayFast's own IP range,
// defeating the allowlist entirely. TRUST_PROXY is the explicit opt-in for
// the case where a real proxy/tunnel genuinely sits in front — set it only
// when that's actually true.
if (process.env.NODE_ENV === 'production' || process.env.TRUST_PROXY === 'true') {
  app.set('trust proxy', 1)
}

app.disable('x-powered-by')

// Gzip (and brotli where libvips/sharp level brotli is unavailable we still
// gzip) compression for all text responses. Applied before any route so HTML,
// CSS, JS and JSON API payloads all get compressed. Content-Length is
// recomputed by the middleware. Threshold=1KB skips tiny responses.
app.use(compression({ threshold: 1024 }))

// Phase-1 structured per-request access log — see docs/perf/codex-autonomous-prompt.md.
// One JSON line per completed request to stdout; Render's log stream picks
// it up. Method, route template, status, duration, bytes out, user id if
// authed. No request body, no query string, no auth headers.
app.use(requestLog())

// Security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'SAMEORIGIN')
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' https://www.payfast.co.za https://sandbox.payfast.co.za",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "connect-src 'self' https://www.payfast.co.za https://sandbox.payfast.co.za " + (process.env.FRONTEND_URL || ''),
    "frame-src 'self' https://www.payfast.co.za https://sandbox.payfast.co.za",
    "frame-ancestors 'self'",
    "base-uri 'self'",
    "form-action 'self' https://www.payfast.co.za https://sandbox.payfast.co.za",
  ].join('; '))
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  }
  next()
})

// Enforce UTF-8 encoding
app.use((req, res, next) => {
  res.charset = 'utf-8';
  next();
})

// SEO: canonical URL normalisation for page requests, and keep API JSON
// out of search indexes (crawlers may fetch it to render pages).
app.use(urlNormalizer())
app.use('/api', apiNoIndex)

// PayFast ITN posts as application/x-www-form-urlencoded — must parse before JSON middleware
app.use('/api/webhooks', express.urlencoded({ extended: false, limit: '10mb' }))

// Capture the raw request bytes alongside the parsed body. Signed webhooks
// (Bob Go HMAC-SHA256) must verify against the exact bytes received, which the
// parsed object can't reproduce. This only stashes a reference — parsing is
// unchanged for every other route.
app.use(express.json({ limit: '2mb', verify: (req, _res, buf) => { req.rawBody = buf } }))
app.use(express.urlencoded({ extended: true, limit: '2mb' }))
app.use(cors({
  origin: process.env.FRONTEND_URL || (process.env.NODE_ENV === 'production' ? false : '*'),
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
}))

app.use('/api/_perf', perfRoutes) // admin-only via requirePerm('perf','read')
app.use('/api/auth', authRoutes)
app.use('/api/products', productRoutes)
app.use('/api/orders', orderRoutes)
app.use('/api/admin', adminRoutes)
app.use('/api/admin/ops', adminOpsRoutes)
// Finance, banking, expenses, fixed assets, budgets, refund approvals, and
// site-wide settings (SMTP creds, payment gateway keys) have no operational
// reason for a Shop Manager or Staff account to touch — gated admin-only here,
// at the mount point, so none of these routers need internal changes. Every
// route inside still also calls requireAdmin itself; this just runs first.
app.use('/api/admin/payments', requireRole('admin'), adminPaymentsRoutes)
app.use('/api/admin/finance', requireRole('admin'), adminFinanceRoutes)
app.use('/api/admin/banking', requireRole('admin'), adminBankingRoutes)
app.use('/api/admin/expenses', requireRole('admin'), adminExpensesRoutes)
app.use('/api/admin/assets', requireRole('admin'), adminAssetsRoutes)
app.use('/api/admin/budgets', requireRole('admin'), adminBudgetsRoutes)
app.use('/api/admin/approvals', requireRole('admin'), adminApprovalsRoutes)
// Admin gets full access; auditor gets read-only (requireRole's own
// auditor-is-GET-only rule) — SARS/VAT compliance oversight is exactly what
// that role exists for. shop_manager/staff stay excluded, same as the rest
// of finance.
app.use('/api/admin/sars', requireRole('admin', 'auditor'), adminSarsRoutes)
app.use('/api/admin/analytics', analyticsRoutes)
app.use('/api/analytics', customerEventRoutes)

app.use('/api/categories', categoryRoutes)
// Collections: public GET for storefront landing pages (filter is inside
// the router — unauthed only sees isActive=true), admin-gated inside the
// router for mutations.
app.use('/api/collections', collectionsRoutes)
// The Scent Journal: public GET for the storefront blog (unauthed sees
// PUBLISHED only), admin-gated mutations via requirePerm('journal', …).
app.use('/api/journal', journalRoutes)
// Catalogue imports: fine-grained permissions on each route via requirePerm
// — admin and shop_manager handle extraction/review/import, staff can view,
// auditor is read-only. Mount gate is the broad "any valid admin role" check
// so non-admin tokens never reach the per-route permission matrix.
app.use('/api/admin/catalogue', requireAdmin, adminCatalogueRoutes)
app.use('/api/admin/shipping', requireAdmin, adminShippingRoutes)
app.use('/api/admin/tcg', requireAdmin, adminTcgRoutes)
app.use('/api/admin/bobgo', requireAdmin, adminBobgoRoutes)
app.use('/api/admin/aramex', requireAdmin, adminAramexRoutes)
// Bestsellers & Featured: badge rules, leaderboard, featured pins
// (requirePerm('products', …) on each route).
app.use('/api/admin/merchandising', requireAdmin, merchandisingRoutes)
app.use('/api/webhooks', webhookRoutes)
app.use('/api/webhooks/tcg', tcgWebhookRoutes)
app.use('/api/webhooks/bobgo', bobgoWebhookRoutes)
app.use('/api/tracking', trackingRoutes)
app.use('/api/quotes', quoteRoutes)
// NOT gated admin-only at the mount point like the routers above — this one
// has a deliberately unauthenticated GET /public sub-route (see settings.js)
// that the public storefront's homepage depends on for hero media/collection
// images. A mount-level gate here would block that too; the actually-sensitive
// routes inside settings.js (full settings list, bulk update, image upload)
// carry their own requireRole('admin') instead.
app.use('/api/admin/settings', settingsRoutes)
app.use('/api/cart', cartRoutes)
app.use('/api/newsletter', newsletterRoutes)
app.use('/api/customers', customerRoutes)
app.use('/api/contact', contactRoutes)
app.use('/api/testimonials', testimonialsRoutes)
app.use('/api/privacy', privacyRoutes)
app.use('/api/admin/privacy', adminPrivacyRoutes)
// Campaigns: public GET /active for the storefront hero, admin CRUD gated
// per-route via requirePerm('campaigns', ...).
app.use('/api/campaigns', campaignRoutes)
app.use('/api/reviews', reviewRoutes)
// Wishlist: mixed public/customer/admin — no mount-level gate; auth is per-route inside
app.use('/api/wishlist', wishlistRoutes)
// Policies: public GET for storefront, admin-gated inside the router for mutations
app.use('/api/policies', policyRoutes)
app.use('/api/admin/policies', requireAdmin, adminPolicyRoutes)

// Back-in-stock alerts: public POST to subscribe, no auth needed
app.use('/api/back-in-stock', backInStockRoutes)
// Scent profile: customer-only
app.use('/api/scent-profile', scentProfileRoutes)
// Scent Discovery: public GET /families for the Discover quiz; everything
// under /admin is gated per route with requirePerm('products', …).
app.use('/api/scent-discovery', scentDiscoveryRoutes)
// Bundles: public GET, admin POST
app.use('/api/bundles', bundleRoutes)
// Promotions: public sale/validate-code, admin CRUD gated per-route
app.use('/api/promotions', promotionRoutes)


// 1. Static Assets & Environment Isolation
const dashboardDir = path.join(rootDir, 'admin-dashboard/dist')

// --- A. Administrative Dashboard (Priority) ---
// Keep the admin portal out of search results at the HTTP layer — this holds
// even if robots.txt is ignored, the SPA's own noindex meta tag never
// executes (JS-less crawler/preview bot), or a page gets linked externally.
app.use('/admin', (req, res, next) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow')
  next()
})
// The dashboard's index.html goes out with the store's favicon written in,
// the same icon every storefront page carries (Settings → Store identity).
// express.static is kept off it (index: false) so every route to the page
// comes through here: /admin/ and the client routes via the SPA catch-all
// below (bare /admin is still redirected to /admin/ by express.static).
const sendDashboard = async (_req, res, next) => {
  try {
    const html = await readFile(path.join(dashboardDir, 'index.html'), 'utf8')
    res.set('Cache-Control', 'no-cache').type('html').send(applySiteIcon(html, await getSiteIconUrl()))
  } catch (err) { next(err) }
}
app.get('/admin/index.html', sendDashboard)
// Serve built dashboard assets. Vite emits content-hashed filenames into
// /admin/assets/, so those are immutable for a year; the rest (index-level
// icons, etc.) revalidate daily.
const adminStaticOpts = {
  index: false,
  maxAge: '1d',
  setHeaders: (res, filePath) => {
    if (/[\\/]assets[\\/]/.test(filePath) && /\.(?:js|css|woff2?|svg|png|jpg|webp|ico)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    }
  },
}
app.use('/admin', express.static(dashboardDir, adminStaticOpts))

// --- B. Public Website (Storefront) ---
// Storefront css/js filenames are NOT content-hashed, so we can't mark them
// immutable. A one-hour max-age with must-revalidate strikes the balance
// between repeat-visit speed (served from disk cache, no round trip) and
// picking up a content edit within the hour; ETag/Last-Modified still return
// 304 on a revalidate so a long cache hit is the common case.
const textAssetOpts = { maxAge: '1h', setHeaders: (res) => { res.setHeader('Cache-Control', 'public, max-age=3600, must-revalidate') } }
const imageAssetOpts = { maxAge: '7d', setHeaders: (res) => { res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400') } }
// Explicitly serve specific directories to prevent project source exposure
app.use('/css', express.static(path.join(rootDir, 'css'), textAssetOpts))
app.use('/js', express.static(path.join(rootDir, 'js'), textAssetOpts))
// Phase 3 F3.1 — transparent WebP content negotiation. For `/images/foo.jpg`
// requests whose Accept header lists image/webp, serve the pre-generated
// `foo.webp` sibling instead. Vary: Accept is set so any upstream cache keys
// the two representations separately. Falls through to the static handler
// below when no sibling exists or the client cannot accept WebP.
if (DATA_ROOT !== rootDir) {
  for (const sub of ['products', 'collections', 'campaigns', 'journal', 'categories', 'site', 'testimonials', 'newsletter']) {
    app.use(`/images/${sub}`, serveModernImage(dataDir('images', sub)))
  }
}
app.use('/images', serveModernImage(path.join(rootDir, 'images')))
// Admin-uploaded images are written under DATA_ROOT (a persistent disk in
// hosted environments). Serve those first so a freshly uploaded or replaced
// image wins; express.static calls next() when a file is absent, so anything
// not on the disk falls through to the git-shipped copy under rootDir below.
// When DATA_ROOT === rootDir (local dev) these are simply the same directory.
if (DATA_ROOT !== rootDir) {
  for (const sub of ['products', 'collections', 'campaigns', 'journal', 'categories', 'site', 'testimonials', 'newsletter']) {
    app.use(`/images/${sub}`, express.static(dataDir('images', sub), imageAssetOpts))
  }
}
app.use('/images', express.static(path.join(rootDir, 'images'), imageAssetOpts))
app.use('/images/newsletter', express.static(path.join(rootDir, 'images/newsletter'), imageAssetOpts))
app.use('/images/collections', express.static(path.join(rootDir, 'images/collections'), imageAssetOpts))
app.use('/images/campaigns', express.static(path.join(rootDir, 'images/campaigns'), imageAssetOpts))
app.use('/images/journal', express.static(path.join(rootDir, 'images/journal'), imageAssetOpts))
app.use('/assets', express.static(path.join(rootDir, 'assets'), imageAssetOpts))
// /extra intentionally NOT served — contains business-sensitive documents
// (price lists, catalogues, internal docs). Access via admin file management only.

// Storefront pages, robots.txt and sitemap.xml. Each page's title,
// description, canonical, robots directive and JSON-LD are written into the
// HTML server-side (see src/seo/pages.js) — same files, same markup.
app.use(createSeoRouter({ rootDir }))

// --- C. Catch-all Routing ---
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/api')) return next()

  // A built file express.static didn't find (e.g. an old page file a tab
  // asks for after a rebuild) is a 404, not the dashboard page: sending
  // HTML as a script hides the real problem behind a MIME-type error.
  if (req.path.startsWith('/admin/assets/')) {
    return res.status(404).type('text').send('Not found')
  }

  // High-fidelity Dashboard routing for SPA
  if (req.path === '/admin' || req.path.startsWith('/admin/')) {
    return sendDashboard(req, res, next)
  }

  next()
})

// Anything else is not a page: 404 (was the homepage with a 200, which
// created unlimited duplicate "soft 404" URLs).
const storefrontNotFound = notFoundHandler({ rootDir })
app.get('*', (req, res, next) => (req.path.startsWith('/api') ? next() : storefrontNotFound(req, res, next)))


app.get('/api/health', (_req, res) => res.json({ status: 'ok' }))

app.use(errorHandler)

app.listen(PORT, () => {
  console.log(`TOCA server running on http://localhost:${PORT}`)
})

// Releases stock held for abandoned/expired checkouts and cancels the orders
// they belonged to, so the "reserved" count never gets permanently stuck.
cron.schedule('*/5 * * * *', async () => {
  try {
    const { releasedCount, cancelledCount } = await sweepExpiredReservations()
    if (releasedCount > 0 || cancelledCount > 0) {
      console.log(`[ReservationSweep] Released ${releasedCount} reservation(s), cancelled ${cancelledCount} order(s).`)
    }
  } catch (err) {
    console.error('[ReservationSweep] Failed:', err)
  }
})

// Nudges customers whose orders are still unpaid past an admin-configured
// threshold (Manual EFT awaiting proof, or PayFast abandoned mid-checkout).
// Off by default — see the "Payment Reminders" Settings card. Hourly is
// coarse enough for an hours-based threshold; independent of the 5-minute
// reservation sweep above (this nudges before expiry, that sweep cancels
// at expiry).
cron.schedule('0 * * * *', async () => {
  try {
    const { sent, skipped } = await sendPaymentReminders()
    if (sent > 0 || skipped > 0) {
      console.log(`[PaymentReminders] Sent ${sent}, skipped ${skipped}.`)
    }
  } catch (err) {
    console.error('[PaymentReminders] Failed:', err)
  }
})

// POPIA data retention — purges whatever DataRetentionPolicy rows currently
// have autoDelete on (admin-configurable from Privacy & POPIA > Retention
// Policy). Daily at 03:00, off-peak for the same reason the other sweeps
// run on their own schedules rather than per-request.
// Every 5 minutes: update promotion statuses (SCHEDULED→ACTIVE, ACTIVE→EXPIRED).
// The promotion engine validates dates in real-time regardless, but this keeps
// the admin dashboard status column accurate.
cron.schedule('*/5 * * * *', async () => {
  try {
    const now = new Date()
    // Activate scheduled promotions whose start time has passed
    const activated = await prisma.promotion.updateMany({
      where: { status: 'SCHEDULED', startsAt: { lte: now }, OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
      data: { status: 'ACTIVE' },
    })
    // Expire active promotions whose end time has passed
    const expired = await prisma.promotion.updateMany({
      where: { status: 'ACTIVE', endsAt: { not: null, lte: now } },
      data: { status: 'EXPIRED' },
    })
    if (activated.count || expired.count) {
      console.log(`[PromotionCron] Activated: ${activated.count}, Expired: ${expired.count}`)
    }
  } catch (err) {
    console.error('[PromotionCron] Error:', err.message)
  }
})

cron.schedule('0 3 * * *', async () => {
  try {
    const results = await runRetentionSweep()
    const withDeletions = results.filter((r) => r.deleted > 0)
    if (withDeletions.length) {
      console.log('[RetentionSweep]', withDeletions.map((r) => `${r.category}: ${r.deleted}`).join(', '))
    }
  } catch (err) {
    console.error('[RetentionSweep] Failed:', err)
  }

  try {
    const purged = await purgeExpiredAdminSessions()
    if (purged > 0) console.log(`[RetentionSweep] Purged ${purged} expired admin session(s).`)
  } catch (err) {
    console.error('[RetentionSweep] Admin session purge failed:', err)
  }

  // Phase 8 F8.1 — RUM sample housekeeping. 30-day rolling window.
  try {
    const purged = await purgeOldPerfRumSamples(30)
    if (purged > 0) console.log(`[RetentionSweep] Purged ${purged} RUM sample(s) older than 30 days.`)
  } catch (err) {
    console.error('[RetentionSweep] RUM sample purge failed:', err)
  }
})

import rateLimit from 'express-rate-limit'

// Phase 7 F7.1 — load-testing bypass for cart/preview/order endpoints.
//
// When PERF_BYPASS_TOKEN is set in the server's environment, a request
// carrying a matching `x-perf-bypass` header skips the rate limiter.
// Used only by the k6 runbook against a staging/local target so one IP
// can generate realistic traffic without tripping the per-IP cap.
//
// NEVER set this variable in production. A no-op in prod: if the env
// var is empty, the skip always returns false — even if an attacker
// sends any `x-perf-bypass` value, the strict equality against `''`
// against a present header returns false, so the limiter still applies.
function perfBypass(req) {
  const expected = process.env.PERF_BYPASS_TOKEN
  if (!expected) return false
  const provided = req.headers['x-perf-bypass']
  return typeof provided === 'string' && provided === expected
}

// Admin login is brute-forceable — this panel holds bank details and order data.
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please try again later.' },
})

// Customer registration — not quite as attack-attractive as login, but we
// still cap it so a scraper can't spin up unlimited accounts from one IP.
// Separate pool from login so a user who mistypes their password doesn't
// lose the ability to register on the same IP. A larger budget than login
// so an office or household behind a single NAT'd IP (where every new TOCA
// customer hits the same limiter bucket) can sign up without being told to
// try again later, and so the smoke test can run end-to-end.
export const registrationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many registration attempts. Please try again later.' },
})

// Forgot/reset password — these endpoints each send an email and do a
// password hash. Separate pool so legitimate recovery attempts aren't
// burned by someone else's login typos on the same IP (home router, café).
export const passwordResetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many password reset requests. Please try again later.' },
})

// Newsletter subscribe is an open, unauthenticated form — a spam/abuse target.
export const newsletterLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please try again later.' },
})

// Contact form is an open, unauthenticated form — a spam/abuse target.
export const contactLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { type: 'error', message: 'Too many requests. Please try again later.' },
})

// Testimonial submission is an open, unauthenticated form — a spam/abuse target.
export const testimonialLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many submissions. Please try again later.' },
})

// Order creation — prevents order-spam from a single IP. Generous enough for
// a household placing several orders, tight enough to stop a scraper.
export const orderCreationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  standardHeaders: true,
  legacyHeaders: false,
  skip: perfBypass,
  message: { error: 'Too many orders. Please try again later.' },
})

// Cart/preview endpoints — these hit the DB on every call. Cap per-IP so an
// abusive client can't exhaust DB connections or rack up currency-conversion calls.
export const cartLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
  skip: perfBypass,
  message: { error: 'Too many requests. Please slow down.' },
})

// Phase 8 F8.1 — Real-user Web Vitals ingestion. A visitor contributes
// at most 5 metrics per page load (LCP/CLS/INP/FCP/TTFB), so 30/min lets
// one IP serve ~6 page loads/min before rate-limiting — well above a
// human pace, below a flood. The endpoint stores a strictly-validated
// row and nothing else, so the limiter's job is purely to cap the
// write rate.
export const rumLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many RUM samples. Please slow down.' },
})

// Courier webhooks are unauthenticated public endpoints (TCG does not sign its
// webhooks), so they're a spoofing/flood target. express-rate-limit keys by IP,
// and every legitimate TCG webhook arrives from TCG's own address — so a flood
// from an attacker IP lands in its own bucket and gets capped without starving
// real TCG traffic. The handler re-verifies each event against TCG's API anyway;
// this just stops an abuser turning the endpoint into a free way to make us hammer
// TCG. Generous enough for a busy day's status changes, tight enough to stop spam.
export const webhookLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  // Webhook senders ignore bodies; 429 status alone tells them to back off.
  message: { ok: false, error: 'rate limited' },
})

// Public order tracking is unauthenticated and, for a TCG order, makes a live
// courier API call on each lookup. Cap per IP so short tracking references
// can't be enumerated into a free way to hammer the courier's API. Generous
// enough for a customer refreshing their own shipment, tight enough to stop a
// scraper walking the keyspace.
export const trackingLimiter = rateLimit({
  windowMs: 1 * 60 * 1000,
  limit: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many tracking requests. Please slow down.' },
})

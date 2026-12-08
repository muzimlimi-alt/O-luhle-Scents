import rateLimit from 'express-rate-limit'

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

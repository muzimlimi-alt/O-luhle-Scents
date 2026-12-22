// Central SEO configuration for the TOCA storefront.
//
// Every server-rendered tag, JSON-LD block, sitemap URL and robots.txt line
// is built from these values, so the canonical origin and brand identity
// live in exactly one place. Values are read lazily (functions, not
// constants) so tests and env changes take effect without a module reload.

// The canonical production origin. The static HTML files hardcode this same
// origin; when PUBLIC_SITE_URL differs, served HTML is rewritten to match
// (see html.js#rewriteOrigin), so the two can never disagree.
export const DEFAULT_ORIGIN = 'https://www.toca.co.za'

export function siteOrigin() {
  const raw = (process.env.PUBLIC_SITE_URL || DEFAULT_ORIGIN).trim().replace(/\/+$/, '')
  return /^https?:\/\/[^/\s]+$/i.test(raw) ? raw : DEFAULT_ORIGIN
}

// Absolute URL on the canonical origin. `path` may already carry a query.
export function absoluteUrl(path = '/') {
  if (/^https?:\/\//i.test(path)) return path
  return siteOrigin() + (path.startsWith('/') ? path : `/${path}`)
}

// Public brand facts. Only values the storefront itself publishes belong
// here (footer, contact block, policy pages): structured data must never
// claim anything a visitor can't see.
export const BRAND = {
  name: 'TOCA',
  legalName: 'TOCA (Pty) Ltd', // footer copyright line
  titleSuffix: ' | TOCA',
  defaultTitle: 'TOCA | Luxury Fragrances',
  defaultDescription: 'Discover the art of fine fragrance. TOCA offers premium extrait de parfum crafted for those who appreciate luxury.',
  defaultImage: '/images/Here_s_an_enhanced_Banana_2_pr_2.jpg',
  email: 'info@toca.co.za',
  telephone: '+27761112096',
  country: 'ZA',
  locale: 'en_ZA',
  language: 'en-ZA',
  currency: 'ZAR',
  // Built-in social profiles, used until the admin saves Site Content →
  // Social media (seo/social.js). Keep in step with SOCIAL_DEFAULTS in
  // js/footer.js and admin-dashboard/src/pages/Content.jsx.
  sameAs: [
    'https://www.instagram.com/tocascents',
    'https://www.facebook.com/tocascents',
    'https://www.tiktok.com/@tocascents',
  ],
  // No standalone logo file exists yet; the header wordmark is text. Set
  // SEO_LOGO_URL (absolute, or a site path such as /images/site/logo.png —
  // square, at least 112x112) once one exists. Until then Organization
  // markup omits `logo` rather than passing off a product photo as one.
  logo: () => (process.env.SEO_LOGO_URL ? absoluteUrl(process.env.SEO_LOGO_URL.trim()) : null),
}

// Stable entity identifiers so every page references the same Organization
// and WebSite nodes instead of declaring new ones.
export const ids = {
  organization: () => `${siteOrigin()}/#organization`,
  website: () => `${siteOrigin()}/#website`,
}

// Google Search Console ownership verification. Never hardcode a token:
// the owner copies it from Search Console into the environment.
//   GOOGLE_SITE_VERIFICATION       → <meta name="google-site-verification"> on the homepage
//   GOOGLE_SITE_VERIFICATION_FILE  → e.g. google1a2b3c4d5e6f7a8b.html, served at that path
export function searchConsoleVerification() {
  const meta = (process.env.GOOGLE_SITE_VERIFICATION || '').trim()
  const file = (process.env.GOOGLE_SITE_VERIFICATION_FILE || '').trim()
  return {
    meta: /^[A-Za-z0-9_-]{10,100}$/.test(meta) ? meta : null,
    file: /^google[a-f0-9]{8,40}\.html$/i.test(file) ? file : null,
  }
}

// Staging/preview deployments set SEO_DISALLOW_ALL=true so a copy of the
// site never competes with production in search results.
export function crawlingDisabled() {
  return process.env.SEO_DISALLOW_ALL === 'true'
}

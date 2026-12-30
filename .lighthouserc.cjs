// Lighthouse CI config — enforces docs/perf/budgets.md.
//
// How to run locally:
//   npx @lhci/cli@latest autorun --config=.lighthouserc.cjs
// (A deployed URL is required; the covered URLs are resolved against
// LHCI_TARGET_URL, defaulting to the Render host.)
//
// In CI (.github/workflows/perf-ci.yml) this runs 3 times per URL on
// the mobile throttling profile and asserts the median against the
// budgets below.
const TARGET = process.env.LHCI_TARGET_URL || 'https://toca-eh6i.onrender.com'
const URLS = [
  '/',
  '/discover.html',
  '/guide.html',
  '/journal.html',
  '/cart.html',
  '/sale.html',
  '/account-login.html',
].map((p) => TARGET + p)

module.exports = {
  ci: {
    collect: {
      url: URLS,
      numberOfRuns: 3,
      settings: {
        preset: 'desktop', // base; emulated settings below override for mobile
        throttlingMethod: 'simulate',
        formFactor: 'mobile',
        screenEmulation: {
          mobile: true,
          width: 375,
          height: 667,
          deviceScaleFactor: 2,
          disabled: false,
        },
        throttling: {
          // Slow 4G profile from Lighthouse default; matches budgets.md.
          rttMs: 150,
          throughputKbps: 1638.4,
          cpuSlowdownMultiplier: 4,
        },
      },
    },
    assert: {
      // Budgets come from docs/perf/budgets.md — mobile p75 figures.
      assertions: {
        // Core Web Vitals (lab approximations of the field metrics):
        'largest-contentful-paint': ['error', { maxNumericValue: 2500 }],
        'cumulative-layout-shift':  ['error', { maxNumericValue: 0.1 }],
        'first-contentful-paint':   ['error', { maxNumericValue: 1800 }],
        'total-blocking-time':      ['error', { maxNumericValue: 200 }],
        // TTFB:
        'server-response-time':     ['error', { maxNumericValue: 800 }],
        // Guardrail scores (budgets.md §Guardrail):
        'categories:accessibility': ['error', { minScore: 0.95 }],
        'categories:best-practices': ['error', { minScore: 0.90 }],
      },
    },
    upload: {
      // Local JSON reports under .lighthouseci/; CI uploads them as a build
      // artifact for review on a failed assertion.
      target: 'filesystem',
      outputDir: '.lighthouseci',
    },
  },
}

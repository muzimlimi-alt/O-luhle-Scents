# TOCA — SEO & Google Search Guide

How the storefront presents itself to search engines, how to configure it,
and the Google Search Console steps only the site owner can perform.

Google decides independently whether to index a page and whether to show
sitelinks under a TOCA search result. Nothing here guarantees either; it gives
Google accurate, crawlable, well-structured pages to work with.

---

## 1. How it works

The storefront is static HTML whose content is loaded by browser JavaScript.
Search engines and link-preview bots need the important facts in the first
HTML response, so the Express server now writes them in before sending each
page. The HTML files, their markup and their styling are unchanged.

| Piece | File |
|---|---|
| Brand facts, canonical origin, env settings | `server/src/seo/config.js` |
| Page rendering (titles, canonicals, robots, JSON-LD), 404s, URL normalisation | `server/src/seo/pages.js` |
| Structured data (Schema.org JSON-LD) | `server/src/seo/structuredData.js` |
| Authoritative prices, stock, promotions | `server/src/seo/catalogue.js` (reuses `lib/promotionEngine.js`) |
| `sitemap.xml` / `robots.txt` (generated from the database) | `server/src/seo/sitemap.js` |
| Tests | `server/tests/seo.test.js` — run `cd server && npm run test:seo` |

If a database read fails while a page is rendered, the plain HTML file is served
instead, so the page still works and only the extra metadata is missing.

## 2. Route classification

| URL | Purpose | Indexing |
|---|---|---|
| `/` | Brand homepage. Carries `OnlineStore` + `WebSite` JSON-LD | Index |
| `/shop.html` | All products | Index |
| `/shop.html?cat=<slug>` | Category landing page (Perfumes, Scented Candles, Bath Salts) | Index while it has active products |
| `/shop.html?collection=<slug>` | Collection landing page (Premium, Signature, …) | Index while it has active products |
| `/shop.html?sort=…`, `price=…`, filters | Sorted/filtered views | Canonical → base listing |
| `/shop.html?q=…` | Internal search results | `noindex, follow` |
| `/product-detail.html?id=<uuid>` | Product page with `Product` + `BreadcrumbList` | Index when ACTIVE. DRAFT/missing → 404, ARCHIVED → 410 |
| `/sale.html` | Live promotions | Index only while an automatic promotion discounts something |
| `/journal.html`, `/guide.html`, `/discover.html`, `/quotes.html` | Editorial / brand | Index |
| `/privacy`, `/returns`, `/shipping`, `/terms`, `/cookies` | Policies (`WebPage` JSON-LD) | Index when PUBLISHED, else 404 |
| `/cart.html`, `/checkout*.html`, `/account*.html`, `/track.html`, `/wishlist-shared.html`, `/unsubscribe.html`, `/contact.html` (redirect stub), `/policy.html` | Transactional / private | `noindex` |
| `/admin/*` | Admin portal (login-protected) | `X-Robots-Tag: noindex, nofollow` |
| `/api/*` | JSON API | `X-Robots-Tag: noindex` |
| Anything else | — | Real `404` + `noindex` |

`robots.txt` disallows nothing. Google has to fetch `/api/*` to render product
and listing pages, and has to fetch noindex pages to see their noindex.
`robots.txt` is not access control: private areas are protected by login.

## 3. Configuration (`server/.env`)

| Variable | Default | Purpose |
|---|---|---|
| `PUBLIC_SITE_URL` | `https://www.toca.co.za` | Canonical origin for every canonical tag, JSON-LD URL, sitemap entry and the robots `Sitemap:` line |
| `SEO_LOGO_URL` | unset | Square logo (≥112×112 px) for the Organization markup. Omitted until a real logo file exists |
| `GOOGLE_SITE_VERIFICATION` | unset | Search Console meta-tag token |
| `GOOGLE_SITE_VERIFICATION_FILE` | unset | Search Console HTML-file name, e.g. `google1a2b….html` |
| `SEO_DISALLOW_ALL` | `false` | Set `true` on staging/preview copies to block all crawling |
| `SEO_CANONICAL_HOST_REDIRECT` | `false` | 301 any other hostname to `PUBLIC_SITE_URL`. Enable only after DNS for the canonical host points at this server |

Restart the server after changing any of these.

## 4. Google Search Console: owner steps

Only the domain owner can do these. Nothing has been verified or submitted yet.

1. **Add a property** at <https://search.google.com/search-console>.
   - *Domain property* (`toca.co.za`, recommended) is verified with a DNS TXT
     record at your domain registrar. No code change is needed.
   - *URL-prefix property* (`https://www.toca.co.za/`) can be verified with the
     **HTML tag** method: copy only the `content="…"` value into
     `GOOGLE_SITE_VERIFICATION`, restart, then click Verify. Or use the
     **HTML file** method: put the file name into
     `GOOGLE_SITE_VERIFICATION_FILE`, restart, then click Verify.
2. **Submit the sitemap:** Sitemaps → enter `sitemap.xml` → Submit.
3. **Inspect the homepage** with URL Inspection, then *Test live URL* and *Request indexing*.
4. **Inspect representative pages:** one perfume, one candle and one bath-salt
   product, a category page (`/shop.html?cat=perfume`) and a policy (`/returns`).
   In *View tested page → Screenshot*, check that the product name, price and
   image are visible.
5. **Indexing → Pages:** after a few days, review "Not indexed" reasons. The
   expected noindex pages (cart, checkout, account…) show up there; that's correct.
6. **Enhancements / Shopping:** check the *Product snippets* and *Merchant
   listings* reports for errors and warnings.
7. **Performance:** watch the queries for "toca" and "toca perfume". Sitelinks
   appear here only once Google chooses to show them.

## 5. Before or at launch

- [ ] Production serves HTTPS on `www.toca.co.za`, and the other hostname
      (`toca.co.za`) 301-redirects to it. Either do this at the host/CDN or set
      `SEO_CANONICAL_HOST_REDIRECT=true`.
- [ ] `PUBLIC_SITE_URL` matches the real production origin.
- [ ] Add a square logo file and set `SEO_LOGO_URL`.
- [ ] Staging copies set `SEO_DISALLOW_ALL=true`.
- [ ] Verify Search Console (§4) and submit the sitemap.

## 6. Content guidance (no code needed)

- Product titles and descriptions come from each product's **SEO title / meta
  description** fields in the admin, falling back to the product description.
  Keep them unique per product.
- Category and collection descriptions in the admin become the landing pages'
  visible subtitle and meta description, so write them for customers.
- Structured data only ever reflects what is in the database: no ratings until
  real approved reviews exist, and sale prices only while an unconditional
  automatic promotion is live.

// Server-side SEO rendering for the storefront's HTML pages.
//
// The storefront is static HTML whose content is filled in by client JS.
// This router serves those same files, but first writes the page-specific
// <title>, description, canonical, robots, Open Graph and JSON-LD into the
// <head> (and the main heading/name into its existing element), so search
// engines and link-preview bots get correct metadata in the initial HTML
// response — without changing markup structure, classes or styling.
//
// If a database read fails, the untouched template is served instead: the
// page still works exactly as before, only without the enriched metadata.

import fs from 'fs/promises'
import path from 'path'
import { Router } from 'express'
import prisma from '../lib/prisma.js'
import { getSaleProducts } from '../lib/promotionEngine.js'
import { BRAND, absoluteUrl, searchConsoleVerification, siteOrigin } from './config.js'
import {
  applyHead, escapeHtml, removeJsonLd, rewriteOrigin, setElementText, setMeta, truncate, plainText,
} from './html.js'
import * as ld from './structuredData.js'
import { socialProfileUrls } from './social.js'
import {
  buildOffers, categoryPath, collectionPath, findActiveCategory, findActiveCollection, listingProducts,
  loadProductForSeo, productImageUrls, productPath,
} from './catalogue.js'
import { POLICY_SLUGS, buildRobotsTxt, buildSitemap } from './sitemap.js'
import { journalPlainText } from '../lib/journalContent.js'
import { applySiteIcon, getSiteIconUrl } from '../lib/siteIcon.js'

const NOINDEX = 'noindex, follow'
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Byline for a journal article's server-rendered <head>-complementary heading.
function articleByline(a) {
  const parts = []
  if (a.authorName) parts.push(`By ${a.authorName}`)
  if (a.publishedAt) parts.push(new Date(a.publishedAt).toLocaleDateString('en-ZA', { day: 'numeric', month: 'long', year: 'numeric' }))
  if (a.readMinutes) parts.push(`${a.readMinutes} min read`)
  return parts.join(' · ')
}
// "Name | TOCA" — admin-written meta titles often already end with the
// brand, so the suffix is only added when it's missing.
export const title = (name) => {
  const t = String(name || '').trim()
  return t.toLowerCase().endsWith(BRAND.titleSuffix.toLowerCase()) ? t : `${t}${BRAND.titleSuffix}`
}

// Pages served as-is apart from canonical-origin alignment. Their static
// <head> already carries correct, page-specific metadata (or noindex).
export const PLAIN_PAGES = [
  'cart.html', 'checkout.html', 'checkout-success.html', 'track.html', 'quotes.html', 'guide.html',
  'discover.html', 'journal.html', 'contact.html', 'wishlist-shared.html', 'unsubscribe.html',
  'account.html', 'account-login.html', 'account-register.html', 'account-forgot-password.html',
  'account-reset-password.html', 'account-email-change-confirm.html', 'account-verify-email.html',
  'policy.html',
]

// Phase 6 F6.1 — which storefront URLs are safe to cache at the CDN edge.
//
// TOCA is cookie-free on the server: every personalisation path
// (cart count, "welcome back …", wishlist state) is hydrated by JS
// from Authorization-header APIs, never rendered into the HTML body.
// That means byte-for-byte response equality for every visitor at the
// same URL — a requirement for shared-cache safety.
//
// A page listed here gets
//   `Cache-Control: public, max-age=0, s-maxage=300, stale-while-revalidate=3600`
// (browsers always revalidate; a CDN keeps a copy for 5 min and serves
// stale-while-revalidate for 1 hour). Everything NOT listed gets
// `private, no-store` — never cached by anything.
//
// Explicit lists (not a negated blocklist) because "forgot to list it"
// must fail SAFE: an unclassified new page is private, not public.
export const PUBLIC_CACHEABLE_HTML_PATHS = new Set([
  '/',
  '/index.html',
  '/shop.html',
  '/product-detail.html',
  '/sale.html',
  '/discover.html',
  '/guide.html',
  '/journal.html',
  '/journal-article.html',
  '/contact.html',
  '/policy.html',
])

const PUBLIC_HTML_CACHE_DIRECTIVE = 'public, max-age=0, s-maxage=300, stale-while-revalidate=3600'
const PRIVATE_HTML_CACHE_DIRECTIVE = 'private, no-store'

export function isCacheableHtmlPath(pathname) {
  if (!pathname) return false
  if (PUBLIC_CACHEABLE_HTML_PATHS.has(pathname)) return true
  // Clean-URL policy routes (/:slug). These are registered one-per-slug
  // with render('policy.html'); caching them needs the same TTL as the
  // underlying policy page.
  if (POLICY_SLUGS.includes(pathname.slice(1))) return true
  return false
}

export function createSeoRouter({ rootDir }) {
  const router = Router()
  const readTemplate = (file) => fs.readFile(path.join(rootDir, file), 'utf8')

  // Phase 6 F6.1 — every HTML response gets an explicit Cache-Control.
  // Without this, Cloudflare falls back to DYNAMIC for the whole path;
  // with it, the CDN rule in docs/perf/cloudflare-cache-rules.md can
  // safely edge-cache the public template pages.
  const send = (res, html, status = 200, { cacheable } = {}) => {
    res.setHeader('Cache-Control', cacheable ? PUBLIC_HTML_CACHE_DIRECTIVE : PRIVATE_HTML_CACHE_DIRECTIVE)
    res.status(status).type('html').send(html)
  }

  // Render `file` through `transform(html) → { html, status } | string`,
  // falling back to the plain template on any error.
  const render = (file, transform) => async (req, res, next) => {
    let template
    try {
      template = await readTemplate(file)
    } catch (err) {
      return next(err)
    }
    // The admin-set favicon goes into every page, including the plain
    // template served when the metadata render below fails.
    const page = applySiteIcon(rewriteOrigin(template), await getSiteIconUrl())
    // Phase 6 F6.1 — the cacheability decision is by REQUEST path, not
    // by source file. `policy.html` serves both `/policy.html` (public)
    // and `/:slug` clean URLs (also public), while `checkout.html` is
    // always private. isCacheableHtmlPath() holds the classification.
    const cacheable = isCacheableHtmlPath(req.path)
    try {
      const out = transform ? await transform(page, req, res) : page
      if (out == null) return // transform already responded (e.g. redirect)
      if (typeof out === 'string') return send(res, out, 200, { cacheable })
      return send(res, out.html, out.status || 200, { cacheable })
    } catch (err) {
      console.error(`[seo] ${file} metadata render failed, serving plain template:`, err.message)
      return send(res, page, 200, { cacheable })
    }
  }

  // ── Homepage ────────────────────────────────────────────────────────────
  const renderHome = render('index.html', async (html) => {
    let out = removeJsonLd(html, ['Organization', 'OnlineStore', 'WebSite'])
    out = applyHead(out, { jsonLd: [ld.organization({ sameAs: await socialProfileUrls() }), ld.website()] })
    const { meta } = searchConsoleVerification()
    if (meta) out = setMeta(out, 'name', 'google-site-verification', meta)
    return out
  })
  router.get('/', renderHome)
  router.get('/index.html', renderHome)

  // ── Product detail ──────────────────────────────────────────────────────
  router.get('/product-detail.html', render('product-detail.html', async (html, req, res) => {
    const id = typeof req.query.id === 'string' ? req.query.id.trim() : ''
    if (!id) {
      res.redirect(301, '/shop.html')
      return null
    }
    const product = await loadProductForSeo(id)
    if (!product || product.status !== 'ACTIVE') {
      // DRAFT/missing → 404; ARCHIVED (discontinued) → 410 Gone. The shell
      // still renders, so an admin previewing a draft sees it as before.
      const status = product?.status === 'ARCHIVED' ? 410 : 404
      return {
        status,
        html: applyHead(html, { title: title('Product not found'), robots: 'noindex, follow' }),
      }
    }

    const url = absoluteUrl(productPath(product.id))
    const images = productImageUrls(product)
    const offers = await buildOffers(product)
    const description = truncate(
      product.metaDescription || product.shortDescription || product.description
        || `${product.name} by ${BRAND.name}.`,
      160,
    )
    const crumbs = [{ name: 'Home', path: '/' }, { name: 'Shop', path: '/shop.html' }]
    if (product.category?.isActive) crumbs.push({ name: product.category.name, path: categoryPath(product.category.slug) })
    crumbs.push({ name: product.name, path: productPath(product.id) })

    let out = applyHead(html, {
      title: title(product.metaTitle || product.name),
      description,
      canonical: url,
      ogType: 'product',
      ...(images[0] ? { image: images[0] } : {}),
      removeJsonLdTypes: ['BreadcrumbList', 'Product'],
      jsonLd: [ld.product({ product, offers, url, images }), ld.breadcrumbList(crumbs)],
      jsonLdIds: ['product-jsonld', null],
    })
    // Same elements client JS fills in moments later — now present in the
    // initial HTML (and the main image starts loading before JS runs).
    out = setElementText(out, '<h1 class="product-info__name">', 'h1', product.name)
    out = setElementText(out, '<span class="product-breadcrumb-name">', 'span', product.name)
    if (product.description) out = setElementText(out, '<p class="product-info__desc">', 'p', plainText(product.description))
    if (product.primaryImage) {
      out = out.replace(
        /<img src="" alt="Product image">/,
        () => `<img src="images/products/${escapeHtml(encodeURIComponent(product.primaryImage))}" alt="${escapeHtml(product.name)}" fetchpriority="high">`,
      )
    }
    return out
  }))

  // ── Shop: catalogue, category and collection landing pages ─────────────
  router.get('/shop.html', render('shop.html', async (html, req) => {
    const q = req.query
    const str = (v) => (typeof v === 'string' ? v.trim() : '')
    const search = str(q.q)
    const catSlug = str(q.cat)
    const collectionSlugs = str(q.collection).split(',').map((s) => s.trim()).filter(Boolean)

    let landing = null // { name, description, path, where, image }
    let unknownFilter = false
    if (collectionSlugs.length === 1) {
      const col = await findActiveCollection(collectionSlugs[0])
      if (col) {
        landing = { name: col.name, description: col.description, path: collectionPath(col.slug), where: { collections: { some: { collectionId: col.id } } } }
      } else unknownFilter = true
    }
    if (!landing && catSlug && catSlug !== 'all') {
      const cat = await findActiveCategory(catSlug)
      if (cat) {
        landing = { name: cat.name, description: cat.description, path: categoryPath(cat.slug), where: { categoryId: cat.id } }
        unknownFilter = false
      } else unknownFilter = true
    }

    if (!landing) {
      // All-products listing. Sort/filter/search variants consolidate onto
      // /shop.html; internal search results stay out of the index.
      const out = applyHead(html, {
        canonical: absoluteUrl('/shop.html'),
        ...(search || unknownFilter ? { robots: NOINDEX } : {}),
      })
      return out
    }

    const products = await listingProducts(landing.where)
    const url = absoluteUrl(landing.path)
    const description = truncate(landing.description || `Shop ${landing.name} from ${BRAND.name}.`, 160)
    let out = applyHead(html, {
      title: title(landing.name),
      description,
      canonical: url,
      // A search inside a category, or an empty listing, is not a landing page.
      ...(search || products.length === 0 ? { robots: NOINDEX } : {}),
      removeJsonLdTypes: ['BreadcrumbList'],
      jsonLd: [
        ld.collectionPage({ name: landing.name, description: plainText(landing.description || ''), url, products }),
        ld.breadcrumbList([{ name: 'Home', path: '/' }, { name: 'Shop', path: '/shop.html' }, { name: landing.name, path: landing.path }]),
      ],
    })
    if (!search) {
      out = setElementText(out, '<h1 data-shop-title>', 'h1', landing.name)
      out = setElementText(out, '<span data-shop-breadcrumb>', 'span', landing.name)
      if (landing.description) {
        out = out.replace(/<p data-shop-subtitle hidden><\/p>/, () => `<p data-shop-subtitle>${escapeHtml(plainText(landing.description))}</p>`)
      }
    }
    return out
  }))

  // ── Sale: indexable only while a live promotion discounts something ────
  router.get('/sale.html', render('sale.html', async (html) => {
    const sale = await getSaleProducts({ page: 1, limit: 1 })
    const live = (sale?.total || sale?.products?.length || 0) > 0
    return applyHead(html, { canonical: absoluteUrl('/sale.html'), robots: live ? 'index, follow' : NOINDEX })
  }))

  // ── Scent Journal article detail ───────────────────────────────────────
  router.get('/journal-article.html', render('journal-article.html', async (html, req, res) => {
    const raw = (typeof req.query.slug === 'string' && req.query.slug.trim())
      || (typeof req.query.id === 'string' && req.query.id.trim()) || ''
    if (!raw) { res.redirect(301, '/journal.html'); return null }

    const article = await prisma.journalArticle.findUnique({
      where: UUID_RE.test(raw) ? { id: raw } : { slug: raw },
    })
    if (!article || article.status !== 'PUBLISHED') {
      // DRAFT/missing → 404; ARCHIVED (retired) → 410 Gone. The shell still
      // renders so client JS can show a friendly "not found" state.
      const status = article?.status === 'ARCHIVED' ? 410 : 404
      return { status, html: applyHead(html, { title: title('Article not found'), robots: NOINDEX }) }
    }

    const canonical = absoluteUrl(`/journal-article.html?slug=${encodeURIComponent(article.slug)}`)
    const description = truncate(
      article.metaDescription || article.excerpt || journalPlainText(article.bodyHtml) || `${article.title} — ${BRAND.name}.`,
      160,
    )
    const images = article.coverImage ? [absoluteUrl(`/images/journal/${encodeURIComponent(article.coverImage)}`)] : []
    const crumbs = [
      { name: 'Home', path: '/' },
      { name: 'The Scent Journal', path: '/journal.html' },
      { name: article.title, path: `/journal-article.html?slug=${encodeURIComponent(article.slug)}` },
    ]

    let out = applyHead(html, {
      title: title(article.metaTitle || article.title),
      description,
      canonical,
      ogType: 'article',
      ...(images[0] ? { image: images[0] } : {}),
      removeJsonLdTypes: ['BreadcrumbList', 'BlogPosting'],
      jsonLd: [
        ld.article({
          title: article.title, description, url: canonical, images,
          datePublished: article.publishedAt, dateModified: article.updatedAt, authorName: article.authorName,
        }),
        ld.breadcrumbList(crumbs),
      ],
    })

    // Fill the initial HTML so crawlers and no-JS visitors get the full story.
    out = setElementText(out, '<p class="article-hero__tag" data-article="tag">', 'p', article.tag || '')
    out = setElementText(out, '<h1 class="article-hero__title" data-article="title">', 'h1', article.title)
    out = setElementText(out, '<p class="article-hero__byline" data-article="byline">', 'p', articleByline(article))
    if (article.coverImage) {
      out = out.replace('<!--ARTICLE_COVER-->', () =>
        `<img src="/images/journal/${escapeHtml(encodeURIComponent(article.coverImage))}" alt="${escapeHtml(article.title)}" fetchpriority="high">`)
    }
    out = out.replace('<!--ARTICLE_BODY-->', () => article.bodyHtml || '')
    return out
  }))

  // ── Policy pages (clean URLs) ───────────────────────────────────────────
  for (const slug of POLICY_SLUGS) {
    router.get(`/${slug}`, render('policy.html', async (html) => {
      const policy = await prisma.legalPolicy.findFirst({
        where: { slug, status: 'PUBLISHED' },
        select: { title: true, metaTitle: true, metaDescription: true, summary: true, content: true, updatedAt: true, publishedAt: true },
      })
      if (!policy) {
        return { status: 404, html: applyHead(html, { title: title('Policy not found'), robots: 'noindex' }) }
      }
      const url = absoluteUrl(`/${slug}`)
      const description = truncate(policy.metaDescription || policy.summary || policy.content, 160)
      return applyHead(html, {
        // Same title the page's own script sets once it loads.
        title: title(policy.metaTitle || policy.title),
        description,
        canonical: url,
        robots: 'index, follow',
        jsonLd: [
          ld.webPage({ name: policy.title, description, url, dateModified: policy.updatedAt, datePublished: policy.publishedAt }),
          ld.breadcrumbList([{ name: 'Home', path: '/' }, { name: policy.title, path: `/${slug}` }]),
        ],
      })
    }))
  }

  // ── Everything else that is a real page: served with origin alignment ──
  for (const file of PLAIN_PAGES) router.get(`/${file}`, render(file))

  // ── robots.txt / sitemap.xml ────────────────────────────────────────────
  router.get('/robots.txt', (_req, res) => {
    res.set('Cache-Control', 'public, max-age=3600').type('text/plain').send(buildRobotsTxt())
  })
  router.get('/sitemap.xml', async (_req, res, next) => {
    try {
      res.set('Cache-Control', 'public, max-age=3600').type('application/xml').send(await buildSitemap())
    } catch (err) { next(err) }
  })
  router.get(/^\/sitemap-(\d+)\.xml$/, async (req, res, next) => {
    try {
      const xml = await buildSitemap(Number(req.params[0]))
      if (!xml) return res.status(404).type('text/plain').send('Not found')
      res.set('Cache-Control', 'public, max-age=3600').type('application/xml').send(xml)
    } catch (err) { next(err) }
  })

  // ── /favicon.ico ────────────────────────────────────────────────────────
  // Browsers request it for documents without a <head> to name an icon (a
  // PDF invoice or an image opened in a tab); send them to the admin-set
  // one. Nothing set → falls through to the 404, as before.
  router.get('/favicon.ico', async (_req, res, next) => {
    const icon = await getSiteIconUrl()
    if (!icon) return next()
    res.set('Cache-Control', 'public, max-age=300').redirect(302, icon)
  })

  // ── Google Search Console HTML-file verification (opt-in via env) ──────
  router.get(/^\/google[a-f0-9]+\.html$/i, (req, res, next) => {
    const { file } = searchConsoleVerification()
    if (!file || req.path.slice(1).toLowerCase() !== file.toLowerCase()) return next()
    res.type('html').send(`google-site-verification: ${file}`)
  })

  return router
}

// Unknown storefront URLs: a real 404 status (no more soft-404 copies of
// the homepage at arbitrary paths). Visitors still see the storefront shell
// so they can navigate on; crawlers see 404 + noindex.
export function notFoundHandler({ rootDir }) {
  return async (_req, res, next) => {
    try {
      let html = rewriteOrigin(await fs.readFile(path.join(rootDir, 'index.html'), 'utf8'))
      html = applySiteIcon(html, await getSiteIconUrl())
      html = removeJsonLd(html, ['Organization', 'OnlineStore', 'WebSite'])
      html = html.replace(/[ \t]*<link\s+rel=["']canonical["'][^>]*>\r?\n?/gi, '')
      html = applyHead(html, { title: title('Page not found'), robots: 'noindex' })
      res.status(404).type('html').send(html)
    } catch (err) { next(err) }
  }
}

// Normalise URL variants that would otherwise be duplicates.
//  • Trailing slashes on page URLs (/shop.html/ → /shop.html).
//  • Optional: non-canonical host → canonical origin, when
//    SEO_CANONICAL_HOST_REDIRECT=true (enable only once DNS for the
//    canonical host points at this server; off by default).
export function urlNormalizer() {
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next()
    if (req.path.startsWith('/api') || req.path.startsWith('/admin')) return next()

    if (process.env.SEO_CANONICAL_HOST_REDIRECT === 'true') {
      const canonicalHost = new URL(siteOrigin()).host
      const host = req.get('host')
      if (host && host.toLowerCase() !== canonicalHost.toLowerCase()) {
        return res.redirect(301, `${siteOrigin()}${req.originalUrl}`)
      }
    }

    if (req.path.length > 1 && req.path.endsWith('/')) {
      const query = req.originalUrl.slice(req.path.length)
      return res.redirect(301, req.path.replace(/\/+$/, '') + query)
    }
    next()
  }
}

// Belt-and-braces: API JSON is never a search result, even though robots.txt
// lets crawlers fetch it to render pages.
export function apiNoIndex(_req, res, next) {
  res.setHeader('X-Robots-Tag', 'noindex')
  next()
}

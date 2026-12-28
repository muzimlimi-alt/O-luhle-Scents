// Dynamic XML sitemap + robots.txt, generated from the live catalogue on
// every request (the catalogue is small; responses are cached for an hour
// by clients/CDNs). Only canonical, indexable, publicly visible URLs are
// listed — the same rules the page renderers use to decide index/noindex.

import prisma from '../lib/prisma.js'
import { getSaleProducts } from '../lib/promotionEngine.js'
import { absoluteUrl, crawlingDisabled, siteOrigin } from './config.js'
import { categoryPath, collectionPath, productImageUrls, productPath } from './catalogue.js'

// Indexable static storefront pages. Transactional, account, search and
// redirect-stub pages are deliberately absent (they carry noindex).
export const STATIC_INDEXABLE_PAGES = ['/', '/shop.html', '/journal.html', '/guide.html', '/discover.html', '/quotes.html']

// Policy slugs with clean URLs (served by policy.html).
export const POLICY_SLUGS = ['privacy', 'returns', 'terms', 'shipping', 'cookies']

// Sitemaps are capped at 50,000 URLs per file; stay well under it.
export const MAX_URLS_PER_SITEMAP = 45000

const xmlEscape = (s) => String(s)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;')

const isoDate = (d) => (d ? new Date(d).toISOString() : null)
const latest = (...dates) => {
  const ts = dates.filter(Boolean).map((d) => new Date(d).getTime()).filter(Number.isFinite)
  return ts.length ? new Date(Math.max(...ts)) : null
}

// Returns [{ loc, lastmod?, images? }] — the entries, before serialisation.
export async function collectSitemapEntries() {
  const entries = []
  const add = (path, lastmod, images) => entries.push({
    loc: absoluteUrl(path),
    ...(lastmod ? { lastmod: isoDate(lastmod) } : {}),
    ...(images?.length ? { images } : {}),
  })

  const [products, categories, collections, policies, articles, sale] = await Promise.all([
    prisma.product.findMany({
      // Gift sets only inside their launch/retirement window.
      where: {
        status: 'ACTIVE',
        OR: [
          { family: { not: 'GIFT_SET' } },
          { AND: [
            { OR: [{ launchDate: null }, { launchDate: { lte: new Date() } }] },
            { OR: [{ retirementDate: null }, { retirementDate: { gt: new Date() } }] },
          ] },
        ],
      },
      select: {
        id: true, name: true, updatedAt: true, primaryImage: true, images: true, categoryId: true,
        collections: { select: { collectionId: true } },
      },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.category.findMany({ where: { isActive: true }, select: { id: true, slug: true, updatedAt: true }, orderBy: { displayOrder: 'asc' } }),
    prisma.collection.findMany({ where: { isActive: true }, select: { id: true, slug: true, updatedAt: true }, orderBy: { displayOrder: 'asc' } }),
    prisma.legalPolicy.findMany({ where: { status: 'PUBLISHED', slug: { in: POLICY_SLUGS } }, select: { slug: true, updatedAt: true, publishedAt: true } }),
    prisma.journalArticle.findMany({ where: { status: 'PUBLISHED' }, select: { slug: true, coverImage: true, title: true, updatedAt: true, publishedAt: true }, orderBy: { publishedAt: 'desc' } }),
    getSaleProducts({ page: 1, limit: 1 }).catch(() => ({ total: 0 })),
  ])

  const newestProduct = latest(...products.map((p) => p.updatedAt))

  for (const path of STATIC_INDEXABLE_PAGES) {
    // The shop listing changes whenever a product does; other static pages
    // have no reliable modification date, so they get none.
    add(path, path === '/shop.html' ? newestProduct : null)
  }

  // Category / collection landing pages — only when they list something.
  for (const c of categories) {
    const members = products.filter((p) => p.categoryId === c.id)
    if (members.length) add(categoryPath(c.slug), latest(c.updatedAt, ...members.map((p) => p.updatedAt)))
  }
  for (const c of collections) {
    const members = products.filter((p) => p.collections.some((pc) => pc.collectionId === c.id))
    if (members.length) add(collectionPath(c.slug), latest(c.updatedAt, ...members.map((p) => p.updatedAt)))
  }

  // Sale page only while an automatic promotion actually discounts something.
  if ((sale?.total || sale?.products?.length || 0) > 0) add('/sale.html', null)

  for (const p of products) {
    add(productPath(p.id), p.updatedAt, productImageUrls(p).map((loc) => ({ loc, title: p.name })))
  }

  for (const pol of policies) add(`/${pol.slug}`, latest(pol.updatedAt, pol.publishedAt))

  // Scent Journal articles — published only, with their cover image.
  for (const a of articles) {
    const images = a.coverImage ? [{ loc: absoluteUrl(`/images/journal/${encodeURIComponent(a.coverImage)}`), title: a.title }] : undefined
    add(`/journal-article.html?slug=${encodeURIComponent(a.slug)}`, latest(a.updatedAt, a.publishedAt), images)
  }

  // De-duplicate defensively (same loc twice would be a sitemap error).
  const seen = new Set()
  return entries.filter((e) => (seen.has(e.loc) ? false : seen.add(e.loc)))
}

export function serializeUrlset(entries) {
  const hasImages = entries.some((e) => e.images?.length)
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"${hasImages ? ' xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"' : ''}>`,
  ]
  for (const e of entries) {
    lines.push('  <url>')
    lines.push(`    <loc>${xmlEscape(e.loc)}</loc>`)
    if (e.lastmod) lines.push(`    <lastmod>${e.lastmod}</lastmod>`)
    for (const img of e.images || []) {
      lines.push(`    <image:image><image:loc>${xmlEscape(img.loc)}</image:loc></image:image>`)
    }
    lines.push('  </url>')
  }
  lines.push('</urlset>')
  return `${lines.join('\n')}\n`
}

export function serializeSitemapIndex(sitemapUrls) {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...sitemapUrls.map((u) => `  <sitemap><loc>${xmlEscape(u)}</loc></sitemap>`),
    '</sitemapindex>',
    '',
  ].join('\n')
}

// /sitemap.xml is a plain urlset while the catalogue fits one file, and
// becomes a sitemap index over /sitemap-N.xml pages once it doesn't.
export async function buildSitemap(page = null) {
  const entries = await collectSitemapEntries()
  const pages = Math.max(1, Math.ceil(entries.length / MAX_URLS_PER_SITEMAP))
  if (page == null) {
    if (pages === 1) return serializeUrlset(entries)
    return serializeSitemapIndex(Array.from({ length: pages }, (_, i) => absoluteUrl(`/sitemap-${i + 1}.xml`)))
  }
  if (page < 1 || page > pages || pages === 1) return null
  return serializeUrlset(entries.slice((page - 1) * MAX_URLS_PER_SITEMAP, page * MAX_URLS_PER_SITEMAP))
}

// robots.txt is a crawl hint, not access control: the admin portal, API
// admin routes, accounts and checkout are protected by authentication, and
// non-public pages carry noindex. Nothing is disallowed here on purpose —
// Google must be able to fetch those pages to see their noindex, and must
// fetch /api/* to render product and listing pages (they load their content
// from the public catalogue API). API responses send X-Robots-Tag: noindex.
export function buildRobotsTxt() {
  if (crawlingDisabled()) {
    return '# Non-production environment: crawling disabled (SEO_DISALLOW_ALL=true).\nUser-agent: *\nDisallow: /\n'
  }
  return [
    '# TOCA | Luxury Fragrances',
    '# Private areas (admin, accounts, checkout) are protected by login and',
    '# marked noindex; this file only guides crawling.',
    '',
    'User-agent: *',
    'Allow: /',
    '',
    `Sitemap: ${siteOrigin()}/sitemap.xml`,
    '',
  ].join('\n')
}

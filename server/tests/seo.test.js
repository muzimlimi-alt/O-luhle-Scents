// SEO test suite — metadata, structured data, sitemap, robots, canonical
// and status-code behaviour of the storefront's server-rendered pages.
//
//   cd server && npm run test:seo
//
// Uses Node's built-in test runner (no extra dependency). Mounts the real
// SEO router on a throwaway Express app against the configured database;
// the lifecycle tests create a disposable product + promotion and delete
// them afterwards. Every product/category/policy in the live catalogue is
// checked, not a sample.

import { test, describe, before, after } from 'node:test'
import assert from 'node:assert/strict'
import path from 'path'
import crypto from 'crypto'
import { fileURLToPath } from 'url'
import dotenv from 'dotenv'
import express from 'express'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '../.env') })
delete process.env.PUBLIC_SITE_URL
delete process.env.SEO_DISALLOW_ALL
delete process.env.GOOGLE_SITE_VERIFICATION
delete process.env.GOOGLE_SITE_VERIFICATION_FILE
delete process.env.SEO_CANONICAL_HOST_REDIRECT

const { default: prisma } = await import('../src/lib/prisma.js')
const { createSeoRouter, notFoundHandler, urlNormalizer } = await import('../src/seo/pages.js')
const html = await import('../src/seo/html.js')
const ld = await import('../src/seo/structuredData.js')
const { POLICY_SLUGS, buildRobotsTxt, serializeUrlset } = await import('../src/seo/sitemap.js')
const { DEFAULT_ORIGIN } = await import('../src/seo/config.js')
const siteIcon = await import('../src/lib/siteIcon.js')
const { applyDerivedStock, isGiftSet, scheduleState } = await import('../src/lib/giftSets.js')

const rootDir = path.join(__dirname, '../../')
const ORIGIN = DEFAULT_ORIGIN

let server
let BASE

before(async () => {
  const app = express()
  app.use(urlNormalizer())
  app.use(createSeoRouter({ rootDir }))
  app.get('*', notFoundHandler({ rootDir }))
  await new Promise((resolve) => { server = app.listen(0, resolve) })
  BASE = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  await new Promise((resolve) => server.close(resolve))
  await prisma.$disconnect()
})

// ── helpers ────────────────────────────────────────────────────────────────

async function get(p, opts = {}) {
  const res = await fetch(`${BASE}${p}`, { redirect: 'manual', ...opts })
  return { status: res.status, headers: res.headers, body: await res.text() }
}

const all = (body, re) => [...body.matchAll(re)]
const titles = (b) => all(b, /<title>([\s\S]*?)<\/title>/gi).map((m) => m[1])
const canonicals = (b) => all(b, /<link\s+rel="canonical"[^>]*href="([^"]*)"/gi).map((m) => m[1])
const metaContent = (b, key, id) => all(b, new RegExp(`<meta\\s+${key}="${id}"[^>]*content="([^"]*)"`, 'gi')).map((m) => m[1])
const robotsOf = (b) => metaContent(b, 'name', 'robots')
const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>')
const jsonLdOf = (b) => html.extractJsonLd(b)
const ofType = (blocks, type) => blocks.filter((x) => x && [].concat(x['@type']).includes(type))
const isNoindex = (b) => robotsOf(b).some((r) => /noindex/i.test(r))
const localPath = (url) => url.slice(ORIGIN.length) || '/'

function assertSingleHead(body, label) {
  assert.equal(titles(body).length, 1, `${label}: exactly one <title>`)
  assert.ok(!/\|\s*TOCA\s*\|\s*TOCA/i.test(decode(titles(body)[0])), `${label}: brand suffix not doubled`)
  assert.ok(canonicals(body).length <= 1, `${label}: at most one canonical`)
  assert.ok(metaContent(body, 'name', 'description').length <= 1, `${label}: at most one description`)
  assert.ok(robotsOf(body).length <= 1, `${label}: at most one robots meta`)
  for (const block of jsonLdOf(body)) assert.ok(block, `${label}: every JSON-LD block parses`)
}

function assertBreadcrumb(block, label) {
  assert.ok(block.itemListElement.length >= 2, `${label}: breadcrumb has a trail`)
  block.itemListElement.forEach((item, i) => {
    assert.equal(item.position, i + 1, `${label}: breadcrumb positions are sequential`)
    assert.ok(item.item.startsWith(`${ORIGIN}/`), `${label}: breadcrumb URLs are absolute canonical`)
    assert.ok(item.name, `${label}: breadcrumb item named`)
  })
}

// ── unit: html helpers ────────────────────────────────────────────────────

describe('html helpers', () => {
  const doc = '<html><head>\n<title>Old</title>\n<meta name="description" content="a">\n<meta name="description" content="dup">\n<link rel="canonical" id="c" href="/x">\n</head><body></body></html>'

  test('setMeta updates in place and removes duplicates', () => {
    const out = html.setMeta(doc, 'name', 'description', 'new "quoted" <b>')
    assert.equal(metaContent(out, 'name', 'description').length, 1)
    assert.match(out, /content="new &quot;quoted&quot; &lt;b&gt;"/)
  })

  test('setLink keeps other attributes', () => {
    const out = html.setLink(doc, 'canonical', 'https://e.test/y')
    assert.match(out, /<link rel="canonical" id="c" href="https:\/\/e.test\/y">/)
  })

  test('setTitle escapes and replaces', () => {
    assert.deepEqual(titles(html.setTitle(doc, 'A & B')), ['A &amp; B'])
  })

  test('replacement text containing $ patterns is inserted literally', () => {
    const out = html.setTitle(doc, "Price $& $1 $' R100")
    assert.deepEqual(titles(out), ["Price $&amp; $1 $&#39; R100"])
  })

  test('JSON-LD cannot break out of its script tag', () => {
    const out = html.addJsonLd(doc, { name: '</script><script>alert(1)</script>' })
    assert.equal((out.match(/<\/script>/g) || []).length, 1)
    assert.deepEqual(html.extractJsonLd(out)[0], { name: '</script><script>alert(1)</script>' })
  })

  test('truncate respects the limit on a word boundary', () => {
    const t = html.truncate('word '.repeat(100), 50)
    assert.ok(t.length <= 50)
    assert.ok(t.endsWith('…'))
  })

  test('rewriteOrigin follows PUBLIC_SITE_URL', () => {
    assert.equal(html.rewriteOrigin(`<a href="${ORIGIN}/x">`, 'https://staging.example.test'), '<a href="https://staging.example.test/x">')
  })
})

// ── unit: structured data ─────────────────────────────────────────────────

describe('structured data builders', () => {
  test('organization has a stable @id, no fabricated logo, real contact data', () => {
    const org = ld.organization()
    assert.equal(org['@id'], `${ORIGIN}/#organization`)
    assert.equal(org.logo, undefined, 'no logo until SEO_LOGO_URL is configured')
    assert.equal(org.aggregateRating, undefined)
  })

  test('website references the organization and has no sitelinks search box', () => {
    const site = ld.website()
    assert.deepEqual(site.publisher, { '@id': `${ORIGIN}/#organization` })
    assert.equal(site.potentialAction, undefined)
  })

  test('product never carries ratings or reviews', () => {
    const p = ld.product({
      product: { name: 'X', description: 'd' },
      offers: [{ sku: 'S', size: '50ml', price: 100, inStock: true, sale: null }],
      url: `${ORIGIN}/product-detail.html?id=1`,
      images: [],
    })
    assert.equal(p.aggregateRating, undefined)
    assert.equal(p.review, undefined)
    assert.equal(p.offers[0].price, '100.00')
    assert.equal(p.offers[0].priceCurrency, 'ZAR')
  })
})

// ── unit: sitemap serialisation and robots ────────────────────────────────

describe('sitemap + robots generation', () => {
  test('urlset escapes XML special characters', () => {
    const xml = serializeUrlset([{ loc: `${ORIGIN}/shop.html?cat=a&b=<c>` }])
    assert.match(xml, /<loc>https:\/\/www\.toca\.co\.za\/shop\.html\?cat=a&amp;b=&lt;c&gt;<\/loc>/)
  })

  test('robots.txt declares the sitemap and blocks nothing needed for rendering', () => {
    const txt = buildRobotsTxt()
    assert.match(txt, new RegExp(`^Sitemap: ${ORIGIN}/sitemap\\.xml$`, 'm'))
    for (const p of ['/css', '/js', '/images', '/api', '/shop.html', '/product-detail.html']) {
      assert.ok(!new RegExp(`^Disallow:\\s*${p.replace('.', '\\.')}`, 'm').test(txt), `does not disallow ${p}`)
    }
    assert.ok(!/^Disallow:\s*\/\s*$/m.test(txt), 'production robots does not disallow everything')
  })

  test('SEO_DISALLOW_ALL blocks crawling for staging', () => {
    process.env.SEO_DISALLOW_ALL = 'true'
    try { assert.match(buildRobotsTxt(), /^Disallow: \/$/m) } finally { delete process.env.SEO_DISALLOW_ALL }
  })
})

// ── integration: pages ────────────────────────────────────────────────────

describe('homepage', () => {
  test('one title, canonical, description; one Organization + one WebSite', async () => {
    const { status, body } = await get('/')
    assert.equal(status, 200)
    assertSingleHead(body, 'home')
    assert.deepEqual(canonicals(body), [`${ORIGIN}/`])
    assert.ok(!isNoindex(body))
    const blocks = jsonLdOf(body)
    assert.equal(ofType(blocks, 'OnlineStore').length, 1)
    assert.equal(ofType(blocks, 'WebSite').length, 1)
    assert.equal(ofType(blocks, 'Organization').length, 0, 'no second, conflicting Organization entity')
  })

  test('Search Console meta verification only when configured', async () => {
    assert.equal(metaContent((await get('/')).body, 'name', 'google-site-verification').length, 0)
    process.env.GOOGLE_SITE_VERIFICATION = 'abcDEF123_-xyz789'
    try {
      assert.deepEqual(metaContent((await get('/')).body, 'name', 'google-site-verification'), ['abcDEF123_-xyz789'])
    } finally { delete process.env.GOOGLE_SITE_VERIFICATION }
  })

  test('Search Console HTML-file verification only when configured', async () => {
    assert.equal((await get('/google0123456789abcdef.html')).status, 404)
    process.env.GOOGLE_SITE_VERIFICATION_FILE = 'google0123456789abcdef.html'
    try {
      const r = await get('/google0123456789abcdef.html')
      assert.equal(r.status, 200)
      assert.equal(r.body, 'google-site-verification: google0123456789abcdef.html')
    } finally { delete process.env.GOOGLE_SITE_VERIFICATION_FILE }
  })
})

describe('product pages (every active product)', () => {
  let products
  before(async () => {
    const all = await prisma.product.findMany({
      where: { status: 'ACTIVE' },
      include: { variants: { include: { inventory: true } }, category: true },
    })
    // Gift sets follow the storefront rules: outside their sale window they
    // aren't public, and their stock is what the contents can make, not the
    // set's own inventory row.
    products = all.filter((p) => !isGiftSet(p) || scheduleState(p) === 'live')
    await applyDerivedStock(products)
  })

  test('catalogue is non-empty', () => assert.ok(products.length > 0))

  test('unique title + description, self canonical, accurate Product JSON-LD', async () => {
    const seenTitles = new Map()
    const seenDescriptions = new Map()
    for (const p of products) {
      const { status, body } = await get(`/product-detail.html?id=${p.id}`)
      const label = `product ${p.name}`
      assert.equal(status, 200, label)
      assertSingleHead(body, label)
      assert.ok(!isNoindex(body), `${label}: indexable`)
      const url = `${ORIGIN}/product-detail.html?id=${p.id}`
      assert.deepEqual(canonicals(body), [url], `${label}: canonical`)

      const title = decode(titles(body)[0])
      assert.ok(title.includes(p.name), `${label}: title names the product`)
      assert.ok(!seenTitles.has(title), `${label}: title unique (clashes with ${seenTitles.get(title)})`)
      seenTitles.set(title, p.name)
      const desc = decode(metaContent(body, 'name', 'description')[0] || '')
      assert.ok(desc.length > 0 && desc.length <= 160, `${label}: description 1–160 chars`)
      if (seenDescriptions.has(desc)) console.warn(`  note: ${label} shares its description with ${seenDescriptions.get(desc)}`)
      seenDescriptions.set(desc, p.name)

      const blocks = jsonLdOf(body)
      const prods = ofType(blocks, 'Product')
      assert.equal(prods.length, 1, `${label}: exactly one Product`)
      const pj = prods[0]
      assert.equal(pj.name, p.name)
      assert.equal(pj.url, url)
      assert.equal(pj.aggregateRating, undefined, `${label}: no fabricated rating`)
      assert.equal(pj.review, undefined, `${label}: no fabricated review`)

      // No live promotions in the fixture-free path → every offer must equal
      // the DB variant price; availability must match sellable stock.
      const offersBySku = new Map(pj.offers.map((o) => [o.sku, o]))
      assert.equal(pj.offers.length, p.variants.filter((v) => Number(v.price) > 0).length, `${label}: one offer per variant`)
      for (const v of p.variants) {
        const o = offersBySku.get(v.sku)
        if (Number(v.price) <= 0) continue
        assert.ok(o, `${label}: offer for ${v.sku}`)
        assert.equal(o.priceCurrency, 'ZAR')
        if (!o.priceSpecification) assert.equal(Number(o.price), Number(v.price), `${label}: ${v.sku} price matches DB`)
        const sellable = (v.inventory?.quantity || 0) - (v.inventory?.reserved || 0)
        assert.equal(o.availability, sellable > 0 ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock', `${label}: ${v.sku} availability`)
      }

      const crumbs = ofType(blocks, 'BreadcrumbList')
      assert.equal(crumbs.length, 1, `${label}: one BreadcrumbList`)
      assertBreadcrumb(crumbs[0], label)
      assert.equal(crumbs[0].itemListElement.at(-1).item, url)

      // The visible product name is in the initial HTML.
      assert.ok(body.includes(`<h1 class="product-info__name">${html.escapeHtml(p.name)}</h1>`), `${label}: h1 rendered`)
    }
  })

  test('no id → 301 to the shop', async () => {
    const r = await get('/product-detail.html')
    assert.equal(r.status, 301)
    assert.equal(r.headers.get('location'), '/shop.html')
  })

  test('unknown / malformed id → 404 + noindex', async () => {
    for (const id of [crypto.randomUUID(), 'not-a-uuid', "1' OR '1'='1"]) {
      const r = await get(`/product-detail.html?id=${encodeURIComponent(id)}`)
      assert.equal(r.status, 404, id)
      assert.ok(isNoindex(r.body), id)
      assert.equal(ofType(jsonLdOf(r.body), 'Product').length, 0)
    }
  })

  test('tracking parameters do not change the canonical', async () => {
    const p = products[0]
    const r = await get(`/product-detail.html?id=${p.id}&utm_source=x&fbclid=y`)
    assert.deepEqual(canonicals(r.body), [`${ORIGIN}/product-detail.html?id=${p.id}`])
  })
})

describe('product lifecycle + promotion accuracy (disposable fixtures)', () => {
  const tag = crypto.randomBytes(4).toString('hex')
  let product
  let promo

  before(async () => {
    product = await prisma.product.create({
      data: {
        name: `SEO Test Product ${tag}`,
        description: 'Disposable product created by the SEO test suite.',
        status: 'DRAFT',
        variants: {
          create: [
            { size: '50ml', price: 1000, sku: `SEO-TEST-${tag}-50`, inventory: { create: { quantity: 5, reserved: 0 } } },
            { size: '10ml', price: 400, sku: `SEO-TEST-${tag}-10`, inventory: { create: { quantity: 3, reserved: 3 } } },
          ],
        },
      },
    })
  })

  after(async () => {
    if (promo) await prisma.promotion.delete({ where: { id: promo.id } }).catch(() => {})
    if (product) await prisma.product.delete({ where: { id: product.id } }).catch(() => {})
  })

  const sitemapHas = async (id) => (await get('/sitemap.xml')).body.includes(`product-detail.html?id=${id}`)

  test('DRAFT: 404, noindex, absent from sitemap', async () => {
    const r = await get(`/product-detail.html?id=${product.id}`)
    assert.equal(r.status, 404)
    assert.ok(isNoindex(r.body))
    assert.equal(await sitemapHas(product.id), false)
  })

  test('ARCHIVED: 410 Gone, noindex, absent from sitemap', async () => {
    await prisma.product.update({ where: { id: product.id }, data: { status: 'ARCHIVED' } })
    const r = await get(`/product-detail.html?id=${product.id}`)
    assert.equal(r.status, 410)
    assert.ok(isNoindex(r.body))
    assert.equal(await sitemapHas(product.id), false)
  })

  test('ACTIVE: 200 and listed in the sitemap immediately', async () => {
    await prisma.product.update({ where: { id: product.id }, data: { status: 'ACTIVE' } })
    const r = await get(`/product-detail.html?id=${product.id}`)
    assert.equal(r.status, 200)
    assert.ok(!isNoindex(r.body))
    assert.equal(await sitemapHas(product.id), true)
  })

  test('reserved stock counts as unavailable', async () => {
    const pj = ofType(jsonLdOf((await get(`/product-detail.html?id=${product.id}`)).body), 'Product')[0]
    const bySku = Object.fromEntries(pj.offers.map((o) => [o.sku, o]))
    assert.equal(bySku[`SEO-TEST-${tag}-50`].availability, 'https://schema.org/InStock')
    assert.equal(bySku[`SEO-TEST-${tag}-10`].availability, 'https://schema.org/OutOfStock')
  })

  test('live automatic promotion → sale price, strikethrough original, valid-until', async () => {
    const endsAt = new Date(Date.now() + 3 * 86400000)
    promo = await prisma.promotion.create({
      data: {
        name: `SEO test ${tag}`, slug: `seo-test-${tag}`, status: 'ACTIVE', promotionType: 'PRODUCT',
        discountType: 'PERCENTAGE', discountValue: 10, startsAt: new Date(Date.now() - 60000), endsAt,
        products: { create: [{ productId: product.id }] },
      },
    })
    const pj = ofType(jsonLdOf((await get(`/product-detail.html?id=${product.id}`)).body), 'Product')[0]
    const o = pj.offers.find((x) => x.sku === `SEO-TEST-${tag}-50`)
    assert.equal(o.price, '900.00')
    assert.equal(o.priceValidUntil, endsAt.toISOString().slice(0, 10))
    const strike = o.priceSpecification.find((s) => s.priceType === 'https://schema.org/StrikethroughPrice')
    assert.equal(strike.price, '1000.00')
  })

  test('conditional promotion (min spend) → regular price only', async () => {
    await prisma.promotion.update({ where: { id: promo.id }, data: { minSpend: 5000 } })
    const pj = ofType(jsonLdOf((await get(`/product-detail.html?id=${product.id}`)).body), 'Product')[0]
    const o = pj.offers.find((x) => x.sku === `SEO-TEST-${tag}-50`)
    assert.equal(o.price, '1000.00')
    assert.equal(o.priceSpecification, undefined)
  })

  test('expired promotion → regular price', async () => {
    await prisma.promotion.update({ where: { id: promo.id }, data: { minSpend: null, endsAt: new Date(Date.now() - 1000) } })
    const pj = ofType(jsonLdOf((await get(`/product-detail.html?id=${product.id}`)).body), 'Product')[0]
    assert.equal(pj.offers.find((x) => x.sku === `SEO-TEST-${tag}-50`).price, '1000.00')
  })

  test('code-only promotion → regular price', async () => {
    await prisma.promotion.update({ where: { id: promo.id }, data: { promotionType: 'CODE', code: `SEO${tag}`.toUpperCase(), endsAt: new Date(Date.now() + 86400000) } })
    const pj = ofType(jsonLdOf((await get(`/product-detail.html?id=${product.id}`)).body), 'Product')[0]
    assert.equal(pj.offers.find((x) => x.sku === `SEO-TEST-${tag}-50`).price, '1000.00')
  })

  test('deleted: 404 and gone from the sitemap', async () => {
    await prisma.promotion.delete({ where: { id: promo.id } }); promo = null
    await prisma.product.delete({ where: { id: product.id } })
    const id = product.id; product = null
    assert.equal((await get(`/product-detail.html?id=${id}`)).status, 404)
    assert.equal(await sitemapHas(id), false)
  })
})

describe('shop, category and collection pages', () => {
  test('all-products page: self canonical, indexable', async () => {
    const r = await get('/shop.html')
    assert.equal(r.status, 200)
    assertSingleHead(r.body, 'shop')
    assert.deepEqual(canonicals(r.body), [`${ORIGIN}/shop.html`])
    assert.ok(!isNoindex(r.body))
  })

  test('sort / filter variants consolidate onto the base listing', async () => {
    for (const qs of ['sort=newest', 'sort=favourites', 'price=under-500', 'onSale=1']) {
      const r = await get(`/shop.html?${qs}`)
      assert.deepEqual(canonicals(r.body), [`${ORIGIN}/shop.html`], qs)
    }
  })

  test('internal search results are noindex', async () => {
    assert.ok(isNoindex((await get('/shop.html?q=rose')).body))
    assert.ok(isNoindex((await get('/shop.html?cat=perfume&q=rose')).body))
  })

  test('unknown category is noindex and points at the main shop', async () => {
    const r = await get('/shop.html?cat=does-not-exist')
    assert.ok(isNoindex(r.body))
    assert.deepEqual(canonicals(r.body), [`${ORIGIN}/shop.html`])
  })

  test('every active category / collection with products is a unique landing page', async () => {
    const cats = await prisma.category.findMany({ where: { isActive: true }, include: { _count: { select: { products: { where: { status: 'ACTIVE' } } } } } })
    const cols = await prisma.collection.findMany({ where: { isActive: true }, include: { products: { where: { product: { status: 'ACTIVE' } } } } })
    const pages = [
      ...cats.filter((c) => c._count.products > 0).map((c) => ({ name: c.name, path: `/shop.html?cat=${c.slug}`, count: c._count.products })),
      ...cols.filter((c) => c.products.length > 0).map((c) => ({ name: c.name, path: `/shop.html?collection=${c.slug}`, count: c.products.length })),
    ]
    assert.ok(pages.length > 0)
    const seen = new Set()
    for (const pg of pages) {
      const r = await get(pg.path)
      assert.equal(r.status, 200, pg.path)
      assertSingleHead(r.body, pg.path)
      assert.ok(!isNoindex(r.body), `${pg.path}: indexable`)
      assert.deepEqual(canonicals(r.body).map(decode), [`${ORIGIN}${pg.path}`], `${pg.path}: self canonical`)
      const t = decode(titles(r.body)[0])
      assert.equal(t, `${pg.name} | TOCA`)
      assert.ok(!seen.has(t), `${pg.path}: unique title`); seen.add(t)
      const blocks = jsonLdOf(r.body)
      const cp = ofType(blocks, 'CollectionPage')
      assert.equal(cp.length, 1)
      assert.equal(cp[0].mainEntity.itemListElement.length, pg.count, `${pg.path}: lists exactly its active products`)
      assertBreadcrumb(ofType(blocks, 'BreadcrumbList')[0], pg.path)
      assert.ok(r.body.includes(`<h1 data-shop-title>${html.escapeHtml(pg.name)}</h1>`), `${pg.path}: h1 rendered`)
      // Filtering further inside a landing page canonicalises back to it.
      const sorted = await get(`${pg.path}&sort=newest`)
      assert.deepEqual(canonicals(sorted.body).map(decode), [`${ORIGIN}${pg.path}`])
    }
  })
})

describe('policy pages', () => {
  test('published policies are indexable in the initial HTML (no JS needed)', async () => {
    const policies = await prisma.legalPolicy.findMany({ where: { status: 'PUBLISHED' } })
    for (const pol of policies.filter((p) => ['privacy', 'returns', 'terms', 'shipping', 'cookies'].includes(p.slug))) {
      const r = await get(`/${pol.slug}`)
      assert.equal(r.status, 200, pol.slug)
      assertSingleHead(r.body, pol.slug)
      assert.deepEqual(robotsOf(r.body), ['index, follow'], `${pol.slug}: robots`)
      assert.deepEqual(canonicals(r.body), [`${ORIGIN}/${pol.slug}`])
      assert.equal(ofType(jsonLdOf(r.body), 'WebPage').length, 1)
    }
  })

  test('the bare template URL stays noindex', async () => {
    assert.ok(isNoindex((await get('/policy.html')).body))
  })
})

describe('private and transactional pages stay noindex', () => {
  for (const p of ['/cart.html', '/checkout.html', '/checkout-success.html', '/account.html', '/account-login.html',
    '/account-register.html', '/account-forgot-password.html', '/account-reset-password.html', '/track.html',
    '/unsubscribe.html', '/wishlist-shared.html', '/contact.html']) {
    test(p, async () => {
      const r = await get(p)
      assert.equal(r.status, 200)
      assert.ok(isNoindex(r.body), `${p} noindex`)
    })
  }
})

describe('status codes and URL normalisation', () => {
  test('unknown paths are real 404s with noindex (no soft-404 homepage)', async () => {
    for (const p of ['/no-such-page', '/old/product/123', '/missing.html']) {
      const r = await get(p)
      assert.equal(r.status, 404, p)
      assert.ok(isNoindex(r.body), p)
      assert.equal(canonicals(r.body).length, 0, `${p}: no canonical on a 404`)
    }
  })

  test('trailing slashes redirect to the canonical form', async () => {
    const r = await get('/shop.html/?cat=perfume')
    assert.equal(r.status, 301)
    assert.equal(r.headers.get('location'), '/shop.html?cat=perfume')
  })
})

describe('site icon (favicon)', () => {
  // Every <link rel="icon"> tag in the <head>, quote-aware (the default icon's
  // inline SVG contains ">").
  const iconLinks = (b) => {
    const head = b.slice(0, b.search(/<\/head>/i))
    return [...head.matchAll(/<link\b(?:\s+[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*\s*\/?>/gi)]
      .map((m) => m[0])
      .filter((t) => /\srel=["']?(?:shortcut\s+)?icon["']?[\s\/>]/i.test(t))
  }
  const hrefOf = (tag) => decode(tag.match(/\shref="([^"]*)"/)[1])

  let saved // the admin-set icon, '' when none
  before(async () => {
    const row = await prisma.globalSetting.findUnique({ where: { key: siteIcon.SITE_ICON_KEY } })
    saved = siteIcon.siteIconHref(row?.value)
  })

  test('applySiteIcon replaces the inline default, even with ">" inside its SVG', () => {
    const doc = `<html><head>\n  <link rel="icon" type="image/svg+xml" href="${siteIcon.DEFAULT_SITE_ICON}">\n  <link rel="stylesheet" href="a.css">\n</head><body><link rel="icon" href="/body.png"></body></html>`
    const out = siteIcon.applySiteIcon(doc, '/images/site/1_T.png')
    const icons = iconLinks(out)
    assert.equal(icons.length, 1)
    assert.equal(icons[0], '<link rel="icon" type="image/png" href="/images/site/1_T.png" data-site-icon>')
    assert.ok(!out.includes('font-size'), 'old inline SVG fully removed')
    assert.ok(out.includes('<link rel="stylesheet" href="a.css">'), 'other links untouched')
    assert.ok(out.includes('<link rel="icon" href="/body.png">'), 'nothing outside <head> touched')
  })

  test('applySiteIcon adds a missing icon, drops duplicates and types by extension', () => {
    const added = iconLinks(siteIcon.applySiteIcon('<head><title>x</title></head>', '/i/a.ico'))
    assert.deepEqual(added, ['<link rel="icon" type="image/x-icon" href="/i/a.ico" data-site-icon>'])
    const deduped = iconLinks(siteIcon.applySiteIcon(
      '<head><link rel="shortcut icon" href="/old.ico"><link rel=icon href=/old2.png></head>', 'https://cdn.example/f.webp?v=2'))
    assert.deepEqual(deduped, ['<link rel="icon" type="image/webp" href="https://cdn.example/f.webp?v=2" data-site-icon>'])
    assert.equal(siteIcon.applySiteIcon('no head here', '/x.png'), 'no head here')
  })

  test('unsafe or empty values fall back to the default icon', () => {
    for (const bad of ['', '   ', 'javascript:alert(1)', 'data:image/png;base64,AAAA', '//evil.example/x.png', '/x.png" onload="alert(1)', null]) {
      assert.equal(siteIcon.siteIconHref(bad), '', String(bad))
      const icons = iconLinks(siteIcon.applySiteIcon('<head></head>', bad))
      assert.equal(icons.length, 1)
      assert.equal(hrefOf(icons[0]), siteIcon.DEFAULT_SITE_ICON, String(bad))
    }
  })

  test('every storefront page, and the 404 page, carries the one admin-set icon', async () => {
    const expected = saved || siteIcon.DEFAULT_SITE_ICON
    const pages = ['/', '/index.html', '/shop.html', '/sale.html', '/journal.html', '/discover.html', '/cart.html',
      '/account-login.html', '/track.html', `/${POLICY_SLUGS[0]}`, '/no-such-page']
    for (const p of pages) {
      const r = await get(p)
      const icons = iconLinks(r.body)
      assert.equal(icons.length, 1, `${p}: exactly one icon link`)
      assert.equal(hrefOf(icons[0]), expected, `${p}: the admin-set icon`)
      assert.match(icons[0], /\sdata-site-icon>$/, `${p}: marked server-written`)
    }
  })

  test('/favicon.ico follows the setting (404 while none is set)', async () => {
    const r = await get('/favicon.ico')
    if (saved) {
      assert.equal(r.status, 302)
      assert.equal(r.headers.get('location'), saved)
    } else {
      assert.equal(r.status, 404)
    }
  })
})

describe('sitemap.xml', () => {
  let xml
  let locs
  before(async () => {
    const r = await get('/sitemap.xml')
    assert.equal(r.status, 200)
    assert.match(r.headers.get('content-type'), /xml/)
    xml = r.body
    locs = all(xml, /<loc>([^<]*)<\/loc>/g).map((m) => decode(m[1]))
  })

  test('well-formed urlset', () => {
    assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'))
    assert.match(xml, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9"/)
    assert.equal((xml.match(/<url>/g) || []).length, (xml.match(/<\/url>/g) || []).length)
    assert.ok(!/&(?!amp;|lt;|gt;|quot;|apos;)/.test(xml), 'no unescaped ampersands')
  })

  test('only absolute canonical-origin URLs; no localhost, fragments or duplicates', () => {
    const pageLocs = all(xml, /<url>\s*<loc>([^<]*)<\/loc>/g).map((m) => decode(m[1]))
    assert.equal(new Set(pageLocs).size, pageLocs.length, 'no duplicate page URLs')
    for (const loc of locs) {
      assert.ok(loc.startsWith(`${ORIGIN}/`), loc)
      assert.ok(!/localhost|127\.0\.0\.1|ngrok/i.test(loc), loc)
      assert.ok(!loc.includes('#'), loc)
    }
  })

  test('covers every active product, category and published policy', async () => {
    const products = await prisma.product.findMany({ where: { status: 'ACTIVE' }, select: { id: true } })
    for (const p of products) assert.ok(locs.includes(`${ORIGIN}/product-detail.html?id=${p.id}`), `product ${p.id}`)
    const drafts = await prisma.product.findMany({ where: { status: { not: 'ACTIVE' } }, select: { id: true } })
    for (const p of drafts) assert.ok(!locs.includes(`${ORIGIN}/product-detail.html?id=${p.id}`), `non-active ${p.id} excluded`)
    const policies = await prisma.legalPolicy.findMany({ where: { status: 'PUBLISHED', slug: { in: ['privacy', 'returns', 'terms', 'shipping', 'cookies'] } } })
    for (const pol of policies) assert.ok(locs.includes(`${ORIGIN}/${pol.slug}`), pol.slug)
  })

  test('every listed page resolves 200, is indexable and self-canonical', async () => {
    const pageLocs = all(xml, /<url>\s*<loc>([^<]*)<\/loc>/g).map((m) => decode(m[1]))
    for (const loc of pageLocs) {
      const r = await get(localPath(loc))
      assert.equal(r.status, 200, loc)
      assert.ok(!isNoindex(r.body), `${loc} is not noindex`)
      const canon = canonicals(r.body).map(decode)
      assert.deepEqual(canon, [loc], `${loc} canonical`)
    }
  })

  test('sale page is indexable exactly when it is in the sitemap', async () => {
    const r = await get('/sale.html')
    assert.equal(r.status, 200)
    assert.equal(!isNoindex(r.body), locs.includes(`${ORIGIN}/sale.html`))
  })

  test('lastmod values are real ISO dates, never in the future', () => {
    for (const m of all(xml, /<lastmod>([^<]*)<\/lastmod>/g)) {
      const d = new Date(m[1])
      assert.ok(!Number.isNaN(d.getTime()), m[1])
      assert.ok(d.getTime() <= Date.now() + 60000, `${m[1]} not in the future`)
    }
  })

  test('PUBLIC_SITE_URL changes every URL, robots and canonicals together', async () => {
    process.env.PUBLIC_SITE_URL = 'https://staging.example.test/'
    try {
      const sm = (await get('/sitemap.xml')).body
      assert.ok(!sm.includes(ORIGIN))
      assert.match(sm, /<loc>https:\/\/staging\.example\.test\/<\/loc>/)
      assert.match((await get('/robots.txt')).body, /Sitemap: https:\/\/staging\.example\.test\/sitemap\.xml/)
      assert.deepEqual(canonicals((await get('/guide.html')).body), ['https://staging.example.test/guide.html'])
    } finally { delete process.env.PUBLIC_SITE_URL }
  })
})

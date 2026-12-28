// Schema.org JSON-LD builders. Every builder takes real catalogue/content
// data and omits a property rather than invent it: no fabricated ratings,
// reviews, shipping promises or return windows.

import { BRAND, absoluteUrl, ids, siteOrigin } from './config.js'
import { plainText } from './html.js'

const CONTEXT = 'https://schema.org'

// sameAs: the social profile URLs (seo/social.js); defaults to the built-in list.
export function organization({ sameAs = BRAND.sameAs } = {}) {
  const logo = BRAND.logo()
  return {
    '@context': CONTEXT,
    '@type': 'OnlineStore',
    '@id': ids.organization(),
    name: BRAND.name,
    legalName: BRAND.legalName,
    url: `${siteOrigin()}/`,
    ...(logo ? { logo } : {}),
    email: BRAND.email,
    telephone: BRAND.telephone,
    address: { '@type': 'PostalAddress', addressCountry: BRAND.country },
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'customer service',
      telephone: BRAND.telephone,
      email: BRAND.email,
      areaServed: BRAND.country,
      availableLanguage: 'English',
    },
    ...(sameAs.length ? { sameAs } : {}),
  }
}

export function website() {
  return {
    '@context': CONTEXT,
    '@type': 'WebSite',
    '@id': ids.website(),
    name: BRAND.name,
    alternateName: BRAND.defaultTitle.replace(' | ', ' '),
    url: `${siteOrigin()}/`,
    inLanguage: BRAND.language,
    publisher: { '@id': ids.organization() },
  }
}

// items: [{ name, path }] in order, root first. Positions start at 1.
export function breadcrumbList(items) {
  return {
    '@context': CONTEXT,
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  }
}

const AVAILABILITY = {
  InStock: 'https://schema.org/InStock',
  OutOfStock: 'https://schema.org/OutOfStock',
}

// product: Prisma product (with brandRef); offers: from offers.js; url: canonical.
export function product({ product: p, offers, url, images }) {
  const description = plainText(p.description || p.shortDescription || p.marketingDescription || '')
  const brandName = p.brandRef?.name || p.brand || BRAND.name
  const data = {
    '@context': CONTEXT,
    '@type': 'Product',
    '@id': `${url}#product`,
    name: p.name,
    url,
    ...(images.length ? { image: images } : {}),
    ...(description ? { description } : {}),
    brand: { '@type': 'Brand', name: brandName },
    ...(p.category?.name ? { category: p.category.name } : {}),
    ...(offers.length === 1 ? { sku: offers[0].sku } : {}),
  }
  if (offers.length) {
    data.offers = offers.map((o) => {
      const offer = {
        '@type': 'Offer',
        ...(offers.length > 1 ? { name: `${p.name} – ${o.size}` } : {}),
        sku: o.sku,
        url,
        price: o.price.toFixed(2),
        priceCurrency: BRAND.currency,
        availability: o.inStock ? AVAILABILITY.InStock : AVAILABILITY.OutOfStock,
        itemCondition: 'https://schema.org/NewCondition',
        seller: { '@id': ids.organization() },
      }
      // A live, unconditional promotion: advertise the sale price only for
      // as long as the promotion itself runs.
      if (o.sale) {
        if (o.sale.endsAt) offer.priceValidUntil = new Date(o.sale.endsAt).toISOString().slice(0, 10)
        offer.priceSpecification = [
          { '@type': 'UnitPriceSpecification', price: o.price.toFixed(2), priceCurrency: BRAND.currency },
          {
            '@type': 'UnitPriceSpecification',
            priceType: 'https://schema.org/StrikethroughPrice',
            price: o.sale.originalPrice.toFixed(2),
            priceCurrency: BRAND.currency,
          },
        ]
      }
      return offer
    })
  }
  return data
}

// Category / collection landing pages: a CollectionPage whose main entity
// lists the products it actually shows. Plain ItemList of URLs — not
// marked up as Products, which belong on the product pages themselves.
export function collectionPage({ name, description, url, products }) {
  return {
    '@context': CONTEXT,
    '@type': 'CollectionPage',
    '@id': `${url}#webpage`,
    name,
    url,
    ...(description ? { description } : {}),
    inLanguage: BRAND.language,
    isPartOf: { '@id': ids.website() },
    ...(products.length ? {
      mainEntity: {
        '@type': 'ItemList',
        numberOfItems: products.length,
        itemListElement: products.map((p, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          url: p.url,
          name: p.name,
        })),
      },
    } : {}),
  }
}

// The Scent Journal article: a BlogPosting. Author defaults to the brand as an
// Organization when no byline was entered; dates/image are omitted when absent
// rather than fabricated.
export function article({ title, description, url, images, datePublished, dateModified, authorName }) {
  return {
    '@context': CONTEXT,
    '@type': 'BlogPosting',
    '@id': `${url}#article`,
    headline: title,
    url,
    mainEntityOfPage: url,
    ...(description ? { description } : {}),
    ...(images && images.length ? { image: images } : {}),
    inLanguage: BRAND.language,
    isPartOf: { '@id': ids.website() },
    publisher: { '@id': ids.organization() },
    author: authorName
      ? { '@type': 'Person', name: authorName }
      : { '@type': 'Organization', name: BRAND.name, '@id': ids.organization() },
    ...(datePublished ? { datePublished: new Date(datePublished).toISOString() } : {}),
    ...(dateModified ? { dateModified: new Date(dateModified).toISOString() } : {}),
  }
}

export function webPage({ name, description, url, dateModified, datePublished, type = 'WebPage' }) {
  return {
    '@context': CONTEXT,
    '@type': type,
    '@id': `${url}#webpage`,
    name,
    url,
    ...(description ? { description } : {}),
    inLanguage: BRAND.language,
    isPartOf: { '@id': ids.website() },
    publisher: { '@id': ids.organization() },
    ...(datePublished ? { datePublished: new Date(datePublished).toISOString() } : {}),
    ...(dateModified ? { dateModified: new Date(dateModified).toISOString() } : {}),
  }
}

// The site icon (favicon). One admin setting (Settings → Store identity →
// Favicon, stored as GlobalSetting `site_favicon_url`) drives every tab:
//  • each storefront page and the admin dashboard's index.html get it
//    written into their <head> as the server sends them (seo/pages.js,
//    index.js), so it is right from the first paint, without JS;
//  • /favicon.ico points at it for documents with no <head> of their own
//    (a PDF invoice or an image opened in a tab).
// Nothing set → the built-in default below, the same one the static
// templates carry.

import configStore from './configStore.js'
import { escapeHtml } from '../seo/html.js'

export const SITE_ICON_KEY = 'site_favicon_url'

// A four-pointed star, drawn as text. Kept identical to the inline default in
// every storefront template and admin-dashboard/index.html.
export const DEFAULT_SITE_ICON = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><text y='.9em' font-size='90'>✦</text></svg>"

const ICON_TYPES = {
  png: 'image/png',
  ico: 'image/x-icon',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
}

// Only a path on this site ("/images/site/…") or an http(s) URL is ever
// written into a page; anything else (javascript:, data:, stray text)
// counts as unset.
export function siteIconHref(raw) {
  const url = String(raw ?? '').trim()
  if (/^\/(?!\/)[^\s"'<>\\]*$/.test(url)) return url
  if (/^https?:\/\/[^\s"'<>\\]+$/i.test(url)) return url
  return ''
}

export function siteIconType(href) {
  if (href.startsWith('data:image/svg+xml')) return 'image/svg+xml'
  const ext = href.split(/[?#]/)[0].match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase()
  return ICON_TYPES[ext] || ''
}

// The saved icon's URL, or '' when none is set. Read through configStore
// (30s cache, cleared the moment Settings saves). Never throws: a failed read
// leaves a page on the default icon rather than failing the page.
export async function getSiteIconUrl() {
  try {
    return siteIconHref(await configStore.get(SITE_ICON_KEY, ''))
  } catch {
    return ''
  }
}

// A whole <link …> tag. Quote-aware, because the default icon is an inline
// SVG whose markup contains ">".
const LINK_TAG_RE = /<link\b(?:\s+[^\s"'>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*\s*\/?>/gi
const ICON_REL_RE = /\srel\s*=\s*(["']?)\s*(?:shortcut\s+)?icon\s*\1(?=[\s\/>])/i

// Point a page's favicon at `url` (unset → the default). The first icon
// <link> in <head> is replaced and any others dropped; one is added if there
// was none. data-site-icon marks it as server-written, so page scripts leave
// it alone.
export function applySiteIcon(html, url) {
  const headEnd = html.search(/<\/head>/i)
  if (headEnd === -1) return html
  const href = siteIconHref(url) || DEFAULT_SITE_ICON
  const type = siteIconType(href)
  const tag = `<link rel="icon"${type ? ` type="${type}"` : ''} href="${escapeHtml(href)}" data-site-icon>`

  let placed = false
  let head = html.slice(0, headEnd).replace(LINK_TAG_RE, (link) => {
    if (!ICON_REL_RE.test(link)) return link
    if (placed) return ''
    placed = true
    return tag
  })
  if (!placed) head += `  ${tag}\n`
  return head + html.slice(headEnd)
}

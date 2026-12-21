// Small, dependency-free helpers that edit the <head> of the storefront's
// static HTML templates before they are sent. Existing tags are updated in
// place (keeping their other attributes); missing ones are inserted before
// </head>. Nothing outside <head> is touched except by the explicit body
// helpers, so page layout and styling are never affected.

import { DEFAULT_ORIGIN, siteOrigin } from './config.js'

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

// Plain text from possibly-HTML content, whitespace collapsed.
export function plainText(value) {
  return String(value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

// Trim to `max` characters on a word boundary, adding an ellipsis.
export function truncate(text, max = 160) {
  const t = plainText(text)
  if (t.length <= max) return t
  const cut = t.slice(0, max - 1)
  const lastSpace = cut.lastIndexOf(' ')
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.–—-]+$/, '')}…`
}

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function insertBeforeHeadEnd(html, tag) {
  return html.replace(/<\/head>/i, () => `  ${tag}\n</head>`)
}

function setAttr(tag, attr, value) {
  const re = new RegExp(`(\\s${attr}=)(["'])[\\s\\S]*?\\2`, 'i')
  const escaped = escapeHtml(value)
  if (re.test(tag)) return tag.replace(re, (_m, prefix) => `${prefix}"${escaped}"`)
  return tag.replace(/\s*\/?>$/, (end) => ` ${attr}="${escaped}"${end}`)
}

export function setTitle(html, title) {
  const tag = `<title>${escapeHtml(title)}</title>`
  if (/<title>[\s\S]*?<\/title>/i.test(html)) return html.replace(/<title>[\s\S]*?<\/title>/i, () => tag)
  return insertBeforeHeadEnd(html, tag)
}

// <meta name="..."> or <meta property="..."> — `key` is "name" or "property".
export function setMeta(html, key, id, content) {
  const re = new RegExp(`<meta\\s+${key}=["']${escapeRegex(id)}["'][^>]*>`, 'gi')
  const matches = html.match(re) || []
  if (matches.length === 0) {
    return insertBeforeHeadEnd(html, `<meta ${key}="${escapeHtml(id)}" content="${escapeHtml(content)}">`)
  }
  // Update the first occurrence and drop any duplicates.
  let seen = false
  return html.replace(re, (tag) => {
    if (seen) return ''
    seen = true
    return setAttr(tag, 'content', content)
  })
}

export function removeMeta(html, key, id) {
  const re = new RegExp(`[ \\t]*<meta\\s+${key}=["']${escapeRegex(id)}["'][^>]*>\\r?\\n?`, 'gi')
  return html.replace(re, '')
}

export function setLink(html, rel, href) {
  const re = new RegExp(`<link\\s+rel=["']${escapeRegex(rel)}["'][^>]*>`, 'gi')
  const matches = html.match(re) || []
  if (matches.length === 0) return insertBeforeHeadEnd(html, `<link rel="${escapeHtml(rel)}" href="${escapeHtml(href)}">`)
  let seen = false
  return html.replace(re, (tag) => {
    if (seen) return ''
    seen = true
    return setAttr(tag, 'href', href)
  })
}

// U+2028/U+2029 (built without literal characters in this source file).
const LINE_SEP_RE = new RegExp(`[${String.fromCharCode(0x2028)}${String.fromCharCode(0x2029)}]`, 'g')

// Serialise JSON for safe embedding inside <script>: "<" can never close the tag.
export function jsonForScript(data) {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(LINE_SEP_RE, (c) => (c.charCodeAt(0) === 0x2028 ? '\\u2028' : '\\u2029'))
}

const JSON_LD_RE = /[ \t]*(?:<!--[^>]*?-->\s*)?<script\s+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>\r?\n?/gi

// Every JSON-LD block in the document, parsed (unparseable blocks → null).
export function extractJsonLd(html) {
  const out = []
  for (const m of html.matchAll(JSON_LD_RE)) {
    try { out.push(JSON.parse(m[1])) } catch { out.push(null) }
  }
  return out
}

// Remove JSON-LD blocks whose @type is in `types` (with their comment label).
export function removeJsonLd(html, types) {
  const set = new Set(types)
  return html.replace(JSON_LD_RE, (block, body) => {
    try {
      const data = JSON.parse(body)
      const t = [].concat(data['@type'] || [])
      return t.some((x) => set.has(x)) ? '' : block
    } catch { return block }
  })
}

// Server-generated blocks carry data-ssr so the page's own scripts know not
// to add a competing client-side copy.
export function addJsonLd(html, data, id) {
  const idAttr = id ? ` id="${escapeHtml(id)}"` : ''
  return insertBeforeHeadEnd(html, `<script type="application/ld+json"${idAttr} data-ssr>${jsonForScript(data)}</script>`)
}

// Static templates hardcode DEFAULT_ORIGIN; keep them aligned with the
// configured canonical origin when it differs.
export function rewriteOrigin(html, origin = siteOrigin()) {
  if (origin === DEFAULT_ORIGIN) return html
  return html.split(DEFAULT_ORIGIN).join(origin)
}

// Apply a full metadata set in one call. Only keys that are provided change.
export function applyHead(html, m) {
  let out = html
  if (m.title) {
    out = setTitle(out, m.title)
    out = setMeta(out, 'property', 'og:title', m.title)
    out = setMeta(out, 'name', 'twitter:title', m.title)
  }
  if (m.description) {
    out = setMeta(out, 'name', 'description', m.description)
    out = setMeta(out, 'property', 'og:description', m.description)
    out = setMeta(out, 'name', 'twitter:description', m.description)
  }
  if (m.canonical) {
    out = setLink(out, 'canonical', m.canonical)
    out = setMeta(out, 'property', 'og:url', m.canonical)
  }
  if (m.robots) out = setMeta(out, 'name', 'robots', m.robots)
  if (m.removeRobots) out = removeMeta(out, 'name', 'robots')
  if (m.ogType) out = setMeta(out, 'property', 'og:type', m.ogType)
  if (m.image) {
    out = setMeta(out, 'property', 'og:image', m.image)
    out = setMeta(out, 'name', 'twitter:image', m.image)
  }
  if (m.removeJsonLdTypes?.length) out = removeJsonLd(out, m.removeJsonLdTypes)
  for (const [i, block] of (m.jsonLd || []).entries()) {
    if (block) out = addJsonLd(out, block, m.jsonLdIds?.[i])
  }
  return out
}

// Replace the inner text of the first element matching `openTagRe` (a
// regex source for the opening tag) with escaped `text`. Used to put the
// real heading/name into the initial HTML that client JS would otherwise
// fill in a moment later — same element, same classes, same styling.
export function setElementText(html, openTagSource, tagName, text) {
  const re = new RegExp(`(${openTagSource})[\\s\\S]*?(</${tagName}>)`, 'i')
  return html.replace(re, (_m, open, close) => `${open}${escapeHtml(text)}${close}`)
}

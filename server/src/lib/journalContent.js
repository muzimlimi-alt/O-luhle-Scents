// The Scent Journal content pipeline.
//
// Editors write articles in a small, familiar Markdown subset. The server
// renders that to HTML and runs the result through sanitize-html before it is
// ever stored or served — the storefront injects the stored HTML with
// innerHTML, so sanitisation MUST happen here (server-side), never on the
// client. We persist both the Markdown (editor source of truth, so the textarea
// round-trips) and the rendered HTML (what the storefront shows).

import sanitizeHtml from 'sanitize-html'

// Article bodies are richer than legal-policy bodies: headings, images and
// pull-quotes are all editorial tools. Still a tight allowlist — no script,
// style, iframe, class or id injection.
const ARTICLE_HTML_OPTIONS = {
  allowedTags: [
    'h2', 'h3', 'h4', 'p', 'br', 'hr',
    'strong', 'em', 'u', 's', 'code', 'pre',
    'ul', 'ol', 'li', 'a', 'blockquote',
    'img', 'figure', 'figcaption',
  ],
  allowedAttributes: {
    a: ['href', 'title', 'rel', 'target'],
    img: ['src', 'alt', 'title', 'loading'],
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  // Relative image paths (e.g. images/journal/foo.jpg) are legitimate here.
  allowProtocolRelative: false,
  allowedSchemesAppliedToAttributes: ['href', 'src'],
  transformTags: {
    a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer', target: '_blank' }),
    img: (tagName, attribs) => ({ tagName, attribs: { ...attribs, loading: 'lazy' } }),
  },
}

export function sanitizeJournalHtml(html) {
  return sanitizeHtml(html || '', ARTICLE_HTML_OPTIONS)
}

const escapeHtml = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

// Inline Markdown → HTML. The whole fragment is HTML-escaped first (so any raw
// `<` in prose is inert); formatting markers are then expanded on the escaped
// text. Code spans are pulled out first so their contents stay literal.
function renderInline(text) {
  const codes = []
  let s = String(text).replace(/`([^`]+)`/g, (_m, c) => {
    codes.push(c)
    return `\u0000C${codes.length - 1}\u0000`
  })

  s = escapeHtml(s)

  // Images ![alt](url) — url can't contain whitespace/parens
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_m, alt, url) => `<img src="${url}" alt="${alt}">`)
  // Links [text](url)
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, url) => `<a href="${url}">${label}</a>`)
  // Bold then italic (order matters so ** isn't eaten by *)
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>')
  s = s.replace(/(^|[^*])\*([^*\s][^*]*?)\*/g, '$1<em>$2</em>')
  s = s.replace(/(^|[^_])_([^_\s][^_]*?)_/g, '$1<em>$2</em>')

  s = s.replace(/\u0000C(\d+)\u0000/g, (_m, i) => `<code>${escapeHtml(codes[Number(i)])}</code>`)
  return s
}

const BLOCK_START = /^(#{1,4}\s|>\s?|[-*+]\s+|\d+\.\s+|(?:-{3,}|\*{3,}|_{3,})\s*$)/

// Block-level Markdown → HTML for the supported subset:
// headings (# … ####), unordered/ordered lists, blockquotes, horizontal rules,
// standalone images (→ <figure>), and paragraphs. The output is still passed
// through sanitizeJournalHtml by the caller — this function only shapes it.
export function renderJournalMarkdown(md) {
  if (!md || !String(md).trim()) return ''
  const lines = String(md).replace(/\r\n?/g, '\n').split('\n')
  const blocks = []
  const isBlank = (l) => !l.trim()
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    if (isBlank(line)) { i++; continue }

    const heading = /^(#{1,4})\s+(.*)$/.exec(line)
    if (heading) {
      const level = Math.min(Math.max(heading[1].length, 2), 4) // # and ## → h2
      blocks.push(`<h${level}>${renderInline(heading[2].trim())}</h${level}>`)
      i++
      continue
    }

    if (/^(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { blocks.push('<hr>'); i++; continue }

    if (/^>\s?/.test(line)) {
      const quote = []
      while (i < lines.length && /^>\s?/.test(lines[i])) { quote.push(lines[i].replace(/^>\s?/, '')); i++ }
      blocks.push(`<blockquote><p>${renderInline(quote.join(' ').trim())}</p></blockquote>`)
      continue
    }

    if (/^[-*+]\s+/.test(line)) {
      const items = []
      while (i < lines.length && /^[-*+]\s+/.test(lines[i])) {
        items.push(`<li>${renderInline(lines[i].replace(/^[-*+]\s+/, '').trim())}</li>`); i++
      }
      blocks.push(`<ul>${items.join('')}</ul>`)
      continue
    }

    if (/^\d+\.\s+/.test(line)) {
      const items = []
      while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
        items.push(`<li>${renderInline(lines[i].replace(/^\d+\.\s+/, '').trim())}</li>`); i++
      }
      blocks.push(`<ol>${items.join('')}</ol>`)
      continue
    }

    const imgOnly = /^!\[([^\]]*)\]\(([^)\s]+)\)\s*$/.exec(line)
    if (imgOnly) {
      const alt = escapeHtml(imgOnly[1])
      const src = escapeHtml(imgOnly[2])
      blocks.push(`<figure><img src="${src}" alt="${alt}">${imgOnly[1] ? `<figcaption>${alt}</figcaption>` : ''}</figure>`)
      i++
      continue
    }

    const para = []
    while (i < lines.length && !isBlank(lines[i]) && !BLOCK_START.test(lines[i])) { para.push(lines[i]); i++ }
    blocks.push(`<p>${renderInline(para.join(' ').trim())}</p>`)
  }

  return blocks.join('\n')
}

// Convenience: Markdown → sanitized storefront HTML in one step.
export function markdownToSafeHtml(md) {
  return sanitizeJournalHtml(renderJournalMarkdown(md))
}

export function journalPlainText(html) {
  return String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
}

// ~200 wpm reading speed, floored at 1 minute. Derived from the Markdown source
// so markup characters don't inflate the count.
export function estimateReadMinutes(markdown) {
  const words = String(markdown || '').trim().split(/\s+/).filter(Boolean).length
  if (!words) return null
  return Math.max(1, Math.round(words / 200))
}

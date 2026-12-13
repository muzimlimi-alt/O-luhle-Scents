import sanitizeHtml from 'sanitize-html'

// Legacy content allowlist — used when a client still sends a flat HTML blob
// instead of structured sections. Keeps h2/h3 because those older policies
// hand-wrote their own heading hierarchy inline.
const POLICY_HTML_OPTIONS = {
  allowedTags: ['h2', 'h3', 'p', 'br', 'strong', 'em', 'u', 'ul', 'ol', 'li', 'a', 'blockquote'],
  allowedAttributes: {
    a: ['href', 'title', 'rel', 'target'],
    h2: ['id'],
    h3: ['id'],
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  transformTags: {
    a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer', target: '_blank' }),
  },
}

// Section-body allowlist — stricter. Headings are structural (owned by the
// Section.heading field), so no h* is allowed in the body. This enforces
// the uniformity the structured editor is designed to guarantee.
const SECTION_HTML_OPTIONS = {
  allowedTags: ['p', 'br', 'strong', 'em', 'u', 'ul', 'ol', 'li', 'a', 'blockquote'],
  allowedAttributes: { a: ['href', 'title', 'rel', 'target'] },
  allowedSchemes: ['http', 'https', 'mailto'],
  transformTags: {
    a: sanitizeHtml.simpleTransform('a', { rel: 'noopener noreferrer', target: '_blank' }),
  },
}

export function sanitizeLegacyContent(html) {
  return sanitizeHtml(html || '', POLICY_HTML_OPTIONS)
}

export function sanitizeSectionBody(html) {
  return sanitizeHtml(html || '', SECTION_HTML_OPTIONS)
}

class PolicyValidationError extends Error {
  constructor(message) {
    super(message)
    this.name = 'PolicyValidationError'
    this.status = 400
  }
}

const MAX_HEADING = 200
const MAX_DEPTH = 3
const MAX_CHILDREN = 10

// Walks the incoming tree, returns a sanitized copy, and throws a 400-tagged
// error if structure limits are exceeded. The returned shape is exactly what
// gets stored as sections_json — ids preserved, heading trimmed/truncated,
// body sanitized, children validated recursively.
export function validateAndSanitizeSectionTree(sections) {
  if (!Array.isArray(sections)) {
    throw new PolicyValidationError('sectionsJson must be an array of sections')
  }

  const walk = (nodes, depth) => {
    if (depth > MAX_DEPTH) {
      throw new PolicyValidationError(`Maximum section nesting depth is ${MAX_DEPTH}`)
    }
    if (nodes.length > MAX_CHILDREN) {
      throw new PolicyValidationError(`Maximum ${MAX_CHILDREN} sections per level`)
    }
    return nodes.map((raw, index) => {
      if (!raw || typeof raw !== 'object') {
        throw new PolicyValidationError(`Section at depth ${depth} index ${index} is not an object`)
      }
      const heading = typeof raw.heading === 'string' ? raw.heading.trim().slice(0, MAX_HEADING) : ''
      if (!heading) {
        throw new PolicyValidationError(`Section at depth ${depth} index ${index} is missing a heading`)
      }
      const children = Array.isArray(raw.children) ? walk(raw.children, depth + 1) : []
      return {
        id: typeof raw.id === 'string' ? raw.id : undefined,
        heading,
        bodyHtml: sanitizeSectionBody(raw.bodyHtml),
        children,
      }
    })
  }

  return walk(sections, 1)
}

const escapeText = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

// Walks a sanitized section tree and emits storefront-ready HTML. Depth maps
// to heading level: depth 1 → h2, depth 2 → h3, depth 3 → h4. Section anchors
// use the dotted number so admins (and the public) can deep-link, e.g.
// #section-1-2.
export function renderSectionsToHtml(sections) {
  const parts = []

  const walk = (nodes, depth, prefix) => {
    nodes.forEach((node, i) => {
      const number = prefix ? `${prefix}.${i + 1}` : `${i + 1}`
      const tag = depth === 1 ? 'h2' : depth === 2 ? 'h3' : 'h4'
      const anchor = `section-${number.replace(/\./g, '-')}`
      parts.push(`<${tag} id="${anchor}">${escapeText(number)} ${escapeText(node.heading)}</${tag}>`)
      if (node.bodyHtml && node.bodyHtml.trim()) parts.push(node.bodyHtml)
      if (node.children && node.children.length) walk(node.children, depth + 1, number)
    })
  }

  walk(sections, 1, '')
  return parts.join('\n')
}

export function tryParseSections(raw) {
  if (raw == null) return null
  if (typeof raw === 'string') {
    const t = raw.trim()
    if (!t) return null
    try {
      return JSON.parse(t)
    } catch {
      throw new PolicyValidationError('sectionsJson is not valid JSON')
    }
  }
  return raw
}

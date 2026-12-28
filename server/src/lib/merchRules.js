import prisma from './prisma.js'

/**
 * Merchandising rules edited in the admin (Catalog → Bestsellers & Featured,
 * Catalog → Scent Discovery):
 *
 *   - badge rules:    when a product earns the automatic Bestseller, Popular
 *                     and New badges (lib/autoBadges.js), plus the sales and
 *                     newness windows the storefront's sorts and New Arrivals
 *                     share with them (lib/merchandising.js).
 *   - pairing rules:  how "Complete the Scent Experience" fills itself
 *                     (lib/pairings.js).
 *   - scent families: the managed list products are filed under, with the
 *                     character line each family gives its products and the
 *                     copy the Discover quiz shows.
 *
 * Each is one JSON GlobalSetting in the 'merchandising' group. The public
 * settings endpoint only serves 'content' and 'store', so none of this is
 * exposed by it. Stored values are merged over the defaults field by field,
 * so a bad or partial value can never break the storefront; saves are
 * validated strictly instead.
 */

export const MERCH_GROUP = 'merchandising'
export const MERCH_KEYS = Object.freeze({
  badges: 'merch_badge_rules',
  pairings: 'merch_pairing_rules',
  families: 'scent_families',
})

// ── Badge rules ──────────────────────────────────────────────────────────────

export const BADGE_RULE_DEFAULTS = Object.freeze({
  salesWindowDays: 90,
  bestsellerEnabled: true,
  bestsellerTopPercent: 15,
  bestsellerMinUnits: 3,
  popularEnabled: true,
  popularTopPercent: 40,
  popularMinUnits: 2,
  popularMinSaves: 3,
  newEnabled: true,
  newDays: 30,
})

const BADGE_RULE_SPEC = {
  salesWindowDays: { type: 'int', min: 7, max: 365, label: 'Sales window' },
  bestsellerEnabled: { type: 'bool', label: 'Bestseller badge' },
  bestsellerTopPercent: { type: 'int', min: 1, max: 100, label: 'Bestseller top %' },
  bestsellerMinUnits: { type: 'int', min: 1, max: 10000, label: 'Bestseller minimum units' },
  popularEnabled: { type: 'bool', label: 'Popular badge' },
  popularTopPercent: { type: 'int', min: 1, max: 100, label: 'Popular top %' },
  popularMinUnits: { type: 'int', min: 1, max: 10000, label: 'Popular minimum units' },
  popularMinSaves: { type: 'int', min: 0, max: 10000, label: 'Popular wishlist saves' },
  newEnabled: { type: 'bool', label: 'New badge' },
  newDays: { type: 'int', min: 1, max: 365, label: 'New for' },
}

// ── Pairing rules ────────────────────────────────────────────────────────────

export const PAIRING_RULE_DEFAULTS = Object.freeze({
  autoFill: true,
  limit: 4,
  crossCategoryOnly: true,
  matchNotes: false,
  minSharedNotes: 2,
  autoOrder: 'newest',
})

export const PAIRING_ORDERS = ['newest', 'bestselling']

const PAIRING_RULE_SPEC = {
  autoFill: { type: 'bool', label: 'Automatic suggestions' },
  limit: { type: 'int', min: 1, max: 8, label: 'Products shown' },
  crossCategoryOnly: { type: 'bool', label: 'Other categories only' },
  matchNotes: { type: 'bool', label: 'Match shared notes' },
  minSharedNotes: { type: 'int', min: 1, max: 6, label: 'Shared notes needed' },
  autoOrder: { type: 'enum', values: PAIRING_ORDERS, label: 'Suggestion order' },
}

// ── Scent families ───────────────────────────────────────────────────────────

// The list the product editor and the Discover quiz used before families were
// managed here: the editor's ten families with their character lines, and
// the quiz's descriptions. Gourmand never had a character line.
export const DEFAULT_SCENT_FAMILIES = Object.freeze([
  { name: 'Floral', character: 'Sweet, Soft, Feminine', description: 'Rose, jasmine, peony — romantic and feminine', showInQuiz: true },
  { name: 'Woody', character: 'Warm, Masculine, Deep', description: 'Oud, sandalwood, cedar — warm and grounding', showInQuiz: true },
  { name: 'Oriental', character: 'Warm, Exotic, Sensual', description: 'Amber, vanilla, spice — rich and opulent', showInQuiz: true },
  { name: 'Fresh', character: 'Fresh, Bright, Uplifting', description: 'Citrus, green, clean — bright and energising', showInQuiz: true },
  { name: 'Fruity', character: 'Sweet, Juicy, Fun', description: 'Berry, peach, apple — playful and sweet', showInQuiz: true },
  { name: 'Aquatic', character: 'Clean, Fresh, Airy', description: 'Ocean, rain, sea salt — cool and refreshing', showInQuiz: true },
  { name: 'Herbal', character: 'Fresh, Herbal, Clean', description: 'Lavender, rosemary, mint — natural and calming', showInQuiz: true },
  { name: 'Chypre', character: 'Complex, Structured, Timeless', description: 'Oakmoss, bergamot, patchouli — elegant and complex', showInQuiz: true },
  { name: 'Citrus', character: 'Fresh, Bright, Uplifting', description: 'Bergamot, lemon, orange — zesty and bright', showInQuiz: true },
  { name: 'Gourmand', character: '', description: 'Vanilla, caramel, cocoa — sweet and comforting', showInQuiz: true },
].map((f) => Object.freeze(f)))

export const FAMILY_LIMITS = Object.freeze({ count: 40, name: 40, character: 150, description: 200 })

// Product.scentFamily is free text that may hold several families
// ("Floral · Oriental"); the shop's facets split it the same way.
export const splitFamilies = (value) =>
  String(value || '').split(/[·,/]+/).map((s) => s.trim()).filter(Boolean)

// ── Text the WIN1252 database can store ──────────────────────────────────────
// Anything else (emoji, most non-Latin scripts) fails the save with a 500, so
// it is refused up front with a message instead.
const WIN1252_EXTRAS = new Set([
  0x20ac, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x017d,
  0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x017e, 0x0178,
])
export function isWin1252Safe(text) {
  for (const ch of String(text)) {
    const cp = ch.codePointAt(0)
    if ((cp >= 0x20 && cp < 0x7f) || (cp >= 0xa0 && cp <= 0xff) || WIN1252_EXTRAS.has(cp)) continue
    return false
  }
  return true
}

// ── Validation ───────────────────────────────────────────────────────────────

function readField(spec, raw) {
  if (spec.type === 'bool') {
    if (raw === true || raw === 'true') return { value: true }
    if (raw === false || raw === 'false') return { value: false }
    return { error: `${spec.label} must be on or off.` }
  }
  if (spec.type === 'int') {
    const n = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw
    if (!Number.isInteger(n)) return { error: `${spec.label} must be a whole number.` }
    if (n < spec.min || n > spec.max) return { error: `${spec.label} must be between ${spec.min} and ${spec.max}.` }
    return { value: n }
  }
  if (spec.type === 'enum') {
    if (!spec.values.includes(raw)) return { error: `${spec.label} must be one of: ${spec.values.join(', ')}.` }
    return { value: raw }
  }
  return { error: `${spec.label} is not valid.` }
}

// strict: every field must be present and valid (saving and previewing).
// lenient: invalid or missing fields fall back to the default (loading).
function readRules(spec, defaults, raw, strict) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
  const rules = {}
  const errors = []
  for (const [key, fieldSpec] of Object.entries(spec)) {
    if (!(key in source)) {
      if (strict) errors.push(`${fieldSpec.label} is missing.`)
      rules[key] = defaults[key]
      continue
    }
    const { value, error } = readField(fieldSpec, source[key])
    if (error) {
      if (strict) errors.push(error)
      rules[key] = defaults[key]
    } else {
      rules[key] = value
    }
  }
  return { rules, errors }
}

export function validateBadgeRules(raw) {
  const { rules, errors } = readRules(BADGE_RULE_SPEC, BADGE_RULE_DEFAULTS, raw, true)
  if (!errors.length && rules.popularTopPercent < rules.bestsellerTopPercent) {
    errors.push('Popular top % must reach at least as far down the ranking as Bestseller top %.')
  }
  return { rules, errors }
}

export function validatePairingRules(raw) {
  return readRules(PAIRING_RULE_SPEC, PAIRING_RULE_DEFAULTS, raw, true)
}

const FAMILY_NAME = /^[\p{L}\p{N}][\p{L}\p{N} '&-]*$/u
const oneLine = (v) => String(v ?? '').replace(/\s+/g, ' ').trim()

// The admin's list, in order. Each entry may carry originalName (its name
// when it was loaded) so a rename can be told apart from a delete + add.
export function validateFamilies(raw) {
  const errors = []
  if (!Array.isArray(raw)) return { families: [], errors: ['families must be a list.'] }
  if (raw.length > FAMILY_LIMITS.count) errors.push(`Keep it to ${FAMILY_LIMITS.count} families or fewer.`)
  const families = []
  const seen = new Set()
  raw.forEach((entry, i) => {
    const name = oneLine(entry?.name)
    const character = oneLine(entry?.character)
    const description = oneLine(entry?.description)
    const originalName = entry?.originalName ? oneLine(entry.originalName) : null
    const where = name || `Family ${i + 1}`
    if (!name) { errors.push(`Family ${i + 1} needs a name.`); return }
    if (name.length > FAMILY_LIMITS.name) errors.push(`${where}: keep the name to ${FAMILY_LIMITS.name} characters.`)
    if (!FAMILY_NAME.test(name)) errors.push(`${where}: use letters, numbers, spaces, apostrophes, & or - in the name.`)
    if (character.length > FAMILY_LIMITS.character) errors.push(`${where}: keep the character line to ${FAMILY_LIMITS.character} characters.`)
    if (description.length > FAMILY_LIMITS.description) errors.push(`${where}: keep the description to ${FAMILY_LIMITS.description} characters.`)
    for (const [label, text] of [['name', name], ['character line', character], ['description', description]]) {
      if (!isWin1252Safe(text)) errors.push(`${where}: the ${label} has a character the database can't store (emoji or non-Latin script).`)
    }
    const key = name.toLowerCase()
    if (seen.has(key)) errors.push(`"${name}" is listed twice.`)
    seen.add(key)
    families.push({ name, character, description, showInQuiz: entry?.showInQuiz !== false, originalName })
  })
  return { families, errors }
}

function readFamilies(raw) {
  if (!Array.isArray(raw)) return DEFAULT_SCENT_FAMILIES.map((f) => ({ ...f }))
  const { families } = validateFamilies(raw)
  return families.map(({ originalName, ...f }) => f)
}

// ── Load / cache / save ──────────────────────────────────────────────────────

const TTL_MS = 30_000
let cache = null
let cachedAt = 0

function parseJson(text) {
  try { return JSON.parse(text) } catch { return undefined }
}

async function loadAll() {
  const rows = await prisma.globalSetting.findMany({
    where: { key: { in: Object.values(MERCH_KEYS) } },
    select: { key: true, value: true },
  })
  const stored = Object.fromEntries(rows.map((r) => [r.key, parseJson(r.value)]))
  return {
    badgeRules: readRules(BADGE_RULE_SPEC, BADGE_RULE_DEFAULTS, stored[MERCH_KEYS.badges], false).rules,
    pairingRules: readRules(PAIRING_RULE_SPEC, PAIRING_RULE_DEFAULTS, stored[MERCH_KEYS.pairings], false).rules,
    scentFamilies: readFamilies(stored[MERCH_KEYS.families]),
    familiesCustomised: MERCH_KEYS.families in stored,
  }
}

export async function getMerchSettings() {
  if (cache && Date.now() - cachedAt < TTL_MS) return cache
  try {
    cache = await loadAll()
    cachedAt = Date.now()
  } catch (err) {
    // Never let a settings read take a storefront page down: last good
    // values, or the defaults.
    console.error('[merchRules] load failed:', err.message)
    if (!cache) {
      return {
        badgeRules: { ...BADGE_RULE_DEFAULTS },
        pairingRules: { ...PAIRING_RULE_DEFAULTS },
        scentFamilies: DEFAULT_SCENT_FAMILIES.map((f) => ({ ...f })),
        familiesCustomised: false,
      }
    }
  }
  return cache
}

export const getBadgeRules = async () => (await getMerchSettings()).badgeRules
export const getPairingRules = async () => (await getMerchSettings()).pairingRules
export const getScentFamilies = async () => (await getMerchSettings()).scentFamilies

export function invalidateMerchSettings() {
  cache = null
  cachedAt = 0
}

// Upsert one setting inside a transaction (tx) and log it.
export async function writeMerchSetting(tx, kind, value, adminId) {
  const key = MERCH_KEYS[kind]
  const text = JSON.stringify(value)
  await tx.globalSetting.upsert({
    where: { key },
    update: { value: text, group: MERCH_GROUP },
    create: { key, value: text, group: MERCH_GROUP },
  })
  await tx.auditLog.create({
    data: { adminUserId: adminId || null, action: 'UPDATE_MERCH_SETTING', entity: 'GlobalSetting', entityId: null, details: { key, value } },
  })
}

export async function saveMerchSetting(kind, value, adminId) {
  await prisma.$transaction((tx) => writeMerchSetting(tx, kind, value, adminId))
  invalidateMerchSettings()
}

// The character line a product gets from its (first) scent family, or null.
export async function familyCharacter(scentFamily) {
  const first = splitFamilies(scentFamily)[0]
  if (!first) return null
  const match = (await getScentFamilies()).find((f) => f.name.toLowerCase() === first.toLowerCase())
  return match?.character || null
}

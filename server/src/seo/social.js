// Social profiles for the Organization `sameAs` property: the links saved in
// the admin (Site Content → Footprint → Social media) as social_<id>_url.
// Until that card has been saved (no social_* setting exists), the built-in
// BRAND.sameAs profiles stand — the same rule js/footer.js follows, so search
// engines and the footer always list the same accounts.

import prisma from '../lib/prisma.js'
import { BRAND } from './config.js'

const NETWORKS = ['instagram', 'facebook', 'tiktok', 'x', 'youtube', 'pinterest', 'linkedin']
const TTL_MS = 60_000 // same as the public settings endpoint's cache

let cached = null
let cachedAt = 0

export async function socialProfileUrls() {
  if (cached && Date.now() - cachedAt < TTL_MS) return cached
  const rows = await prisma.globalSetting.findMany({
    where: { key: { startsWith: 'social_' } },
    select: { key: true, value: true },
  })
  if (!rows.length) {
    cached = BRAND.sameAs
  } else {
    const byKey = new Map(rows.map((r) => [r.key, String(r.value || '').trim()]))
    cached = NETWORKS
      .map((id) => byKey.get(`social_${id}_url`) || '')
      .filter((url) => /^https?:\/\/\S+$/i.test(url))
  }
  cachedAt = Date.now()
  return cached
}

import prisma from './prisma.js'

// Finds promotions relevant to a campaign based on shared dates/targeting
async function suggestPromotionsForCampaign(campaignId) {
  const campaign = await prisma.homepageCampaign.findUnique({
    where: { id: campaignId },
    include: { promotions: { select: { id: true } } },
  })
  if (!campaign) return { linked: [], suggestions: [], warnings: [] }

  const linked = await prisma.promotion.findMany({
    where: { campaignId },
    select: {
      id: true, name: true, slug: true, status: true,
      promotionType: true, discountType: true, discountValue: true,
      startsAt: true, endsAt: true, code: true, publicLabel: true,
      _count: { select: { usages: true } },
    },
  })

  // Find promotions with overlapping dates that aren't already linked
  const linkedIds = linked.map(p => p.id)
  const overlapping = await prisma.promotion.findMany({
    where: {
      id: { notIn: linkedIds },
      status: { in: ['ACTIVE', 'SCHEDULED', 'DRAFT'] },
      startsAt: { lte: campaign.endsAt || new Date('2099-12-31') },
      OR: [
        { endsAt: null },
        { endsAt: { gte: campaign.startsAt } },
      ],
    },
    select: {
      id: true, name: true, slug: true, status: true,
      promotionType: true, discountType: true, discountValue: true,
      startsAt: true, endsAt: true, code: true,
    },
    take: 10,
  })

  const warnings = []

  // Check if campaign has marketing language but no linked promotion
  const marketingText = [campaign.heading, campaign.subheading, campaign.eyebrow].join(' ').toLowerCase()
  const saleWords = ['sale', 'discount', 'off', 'save', 'deal', 'special', 'promo']
  const mentionsDiscount = saleWords.some(w => marketingText.includes(w))
  if (mentionsDiscount && linked.length === 0) {
    warnings.push({
      type: 'warning',
      message: 'This campaign mentions a discount but has no linked promotion. Customers may expect a discount that does not exist.',
    })
  }

  // Check date mismatches between campaign and linked promotions
  for (const promo of linked) {
    if (new Date(promo.startsAt) > new Date(campaign.startsAt)) {
      warnings.push({
        type: 'info',
        message: `Promotion "${promo.name}" starts after the campaign. Customers will see the campaign banner before the discount is active.`,
      })
    }
    if (promo.endsAt && campaign.endsAt && new Date(promo.endsAt) < new Date(campaign.endsAt)) {
      warnings.push({
        type: 'info',
        message: `Promotion "${promo.name}" ends before the campaign. The campaign banner will remain visible after the discount expires.`,
      })
    }
    if (['EXPIRED', 'ARCHIVED', 'PAUSED'].includes(promo.status)) {
      warnings.push({
        type: 'warning',
        message: `Linked promotion "${promo.name}" is ${promo.status.toLowerCase()}. Its discount is not applying.`,
      })
    }
  }

  return { linked, suggestions: overlapping, warnings }
}

// Finds campaigns relevant to a promotion
async function suggestCampaignsForPromotion(promotionId) {
  const promo = await prisma.promotion.findUnique({
    where: { id: promotionId },
    include: { campaign: { select: { id: true, name: true } } },
  })
  if (!promo) return { linked: null, suggestions: [], warnings: [] }

  const linked = promo.campaign

  // Find campaigns with overlapping dates
  const overlapping = await prisma.homepageCampaign.findMany({
    where: {
      id: linked ? { not: linked.id } : undefined,
      startsAt: { lte: promo.endsAt || new Date('2099-12-31') },
      OR: [
        { endsAt: null },
        { endsAt: { gte: promo.startsAt } },
      ],
    },
    select: { id: true, name: true, heading: true, startsAt: true, endsAt: true, isActive: true },
    take: 10,
  })

  const warnings = []
  if (!linked && promo.promotionType !== 'CODE') {
    warnings.push({
      type: 'info',
      message: 'This promotion has no linked campaign. It will apply silently — customers will see sale badges and pricing but no dedicated marketing banner.',
    })
  }

  return { linked, suggestions: overlapping, warnings }
}

// Validate consistency between a campaign and its linked promotions
async function validateMarketingConsistency(campaignId) {
  const result = await suggestPromotionsForCampaign(campaignId)
  return {
    isValid: result.warnings.filter(w => w.type === 'warning').length === 0,
    warnings: result.warnings,
    linkedCount: result.linked.length,
  }
}

export {
  suggestPromotionsForCampaign,
  suggestCampaignsForPromotion,
  validateMarketingConsistency,
}

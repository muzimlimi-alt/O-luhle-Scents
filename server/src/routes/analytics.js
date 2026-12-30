/**
 * GET /api/admin/analytics
 *
 * Returns aggregated sales data for the admin dashboard.
 * All calculations are done server-side from the database — never from
 * frontend-reported values.
 *
 * Query param:
 *   period (number, default 30) — number of days to look back for daily data
 */

import { Router } from 'express'
import prisma from '../lib/prisma.js'
import { requireAdmin } from '../middleware/auth.js'

const router = Router()

// ─── GET /api/admin/analytics ─────────────────────────────────────────────────
router.get('/', requireAdmin, async (req, res, next) => {
  try {
    const period = Math.min(Math.max(parseInt(req.query.period) || 30, 1), 365)
    const since  = new Date(Date.now() - period * 24 * 60 * 60 * 1000)

    const now          = new Date()
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1)
    const startOfLast  = new Date(now.getFullYear(), now.getMonth() - 1, 1)

    // Independent aggregations, all read-only — fire them in parallel so the
    // dashboard isn't 5 round-trips deep. The "retention" query that depends
    // on the customer-id list is kept sequential after this.
    //
    // (4) top-products used to be an unbounded `orderItem.findMany` that
    // joined variant+product for every historical row and aggregated in JS.
    // It is now a single grouped SQL, with a one-shot name/SKU hydration
    // for just the top 5. The frozen-snapshot-first rule
    // (productNameSnapshot/skuSnapshot win over the live Product name) is
    // preserved via COALESCE and the fallback join below.
    const [
      revenueData,
      statusCounts,
      dailyRaw,
      topRaw,
      thisMonthAgg,
      lastMonthAgg,
      recentCustomers,
    ] = await Promise.all([
      prisma.order.aggregate({
        where:  { status: { in: ['paid', 'shipped', 'delivered'] } },
        _sum:   { totalAmount: true },
        _count: { id: true },
      }),
      prisma.order.groupBy({
        by:      ['status'],
        _count:  { id: true },
        orderBy: { _count: { id: 'desc' } },
      }),
      prisma.$queryRaw`
        SELECT
          date_trunc('day', "created_at" AT TIME ZONE 'UTC')::date AS day,
          COUNT(*)::int                                            AS count,
          COALESCE(SUM("total_amount"), 0)::float                 AS revenue
        FROM "orders"
        WHERE "created_at" >= ${since}
        GROUP BY day
        ORDER BY day ASC
      `,
      prisma.$queryRaw`
        SELECT
          "variant_id"                                      AS variant_id,
          MAX("product_name_snapshot")                      AS name_snapshot,
          MAX("sku_snapshot")                               AS sku_snapshot,
          SUM("quantity")::bigint                           AS total_units,
          SUM("quantity" * "price_at_purchase")::float      AS total_revenue
        FROM "order_items"
        GROUP BY "variant_id"
        ORDER BY total_units DESC NULLS LAST
        LIMIT 5
      `,
      prisma.order.aggregate({
        where: {
          status:    { in: ['paid', 'shipped', 'delivered'] },
          createdAt: { gte: startOfMonth },
        },
        _sum: { totalAmount: true },
      }),
      prisma.order.aggregate({
        where: {
          status:    { in: ['paid', 'shipped', 'delivered'] },
          createdAt: { gte: startOfLast, lt: startOfMonth },
        },
        _sum: { totalAmount: true },
      }),
      prisma.order.findMany({
        where:    { createdAt: { gte: since }, customerId: { not: null } },
        select:   { customerId: true },
        distinct: ['customerId'],
      }),
    ])

    const totalRevenue = revenueData._sum.totalAmount || 0
    const paidCount    = revenueData._count.id || 0
    const avgOrderValue = paidCount > 0 ? totalRevenue / paidCount : 0

    const funnel = statusCounts.map(s => ({ status: s.status, count: s._count.id }))
    const totalOrders = funnel.reduce((s, r) => s + r.count, 0)

    const daily = dailyRaw.map(row => ({
      date:    row.day.toISOString().slice(0, 10),
      count:   Number(row.count),
      revenue: Number(row.revenue),
    }))

    // Hydrate names/SKUs only for rows where the frozen snapshot is missing
    // (pre-PIM-Phase-1 history). One follow-up query, bounded to ≤5 ids.
    const missingNameVariantIds = topRaw
      .filter(r => !r.name_snapshot && r.variant_id)
      .map(r => r.variant_id)
    const variantLookup = new Map()
    if (missingNameVariantIds.length > 0) {
      const rows = await prisma.productVariant.findMany({
        where: { id: { in: missingNameVariantIds } },
        select: { id: true, sku: true, product: { select: { name: true } } },
      })
      for (const v of rows) variantLookup.set(v.id, v)
    }
    const topProducts = topRaw.map(r => {
      const live = r.variant_id ? variantLookup.get(r.variant_id) : null
      return {
        variantId:    r.variant_id,
        name:         r.name_snapshot || live?.product?.name || '(deleted)',
        sku:          r.sku_snapshot  || live?.sku            || '—',
        totalUnits:   Number(r.total_units),
        totalRevenue: Number(r.total_revenue || 0),
      }
    })

    const thisMonth  = thisMonthAgg._sum.totalAmount  || 0
    const lastMonth  = lastMonthAgg._sum.totalAmount  || 0
    const pctChange  = lastMonth > 0
      ? Math.round(((thisMonth - lastMonth) / lastMonth) * 100)
      : null

    const recentCustomerIds = recentCustomers.map(c => c.customerId)

    let returningCount = 0
    if (recentCustomerIds.length > 0) {
      const priorOrders = await prisma.order.findMany({
        where:    { customerId: { in: recentCustomerIds }, createdAt: { lt: since } },
        select:   { customerId: true },
        distinct: ['customerId'],
      })
      returningCount = priorOrders.length
    }

    const retention = {
      activeCustomers: recentCustomerIds.length,
      returning:        returningCount,
      rate:             recentCustomerIds.length > 0
        ? Math.round((returningCount / recentCustomerIds.length) * 100)
        : null,
    }

    // ── Registration conversion funnel (customer_events) ──────────────────────
    // Counts of each account-prompt event over the selected period. The table
    // may not exist on a DB that hasn't run the migration yet, so this is
    // best-effort and never fails the whole report.
    let registrationFunnel = {}
    try {
      const evRows = await prisma.$queryRaw`
        SELECT type, COUNT(*)::int AS count
        FROM customer_events
        WHERE created_at >= ${since}
        GROUP BY type`
      registrationFunnel = Object.fromEntries(evRows.map(r => [r.type, r.count]))
    } catch (_) { /* table absent / pre-migration — leave empty */ }

    res.json({
      period,
      revenue: {
        total:     totalRevenue,
        paid:      paidCount,
        average:   Math.round(avgOrderValue * 100) / 100,
        thisMonth,
        lastMonth,
        growth:    pctChange,   // % change vs last month, null if no last-month data
      },
      totalOrders,
      funnel,
      daily,
      topProducts,
      retention,
      registrationFunnel,
    })
  } catch (err) {
    next(err)
  }
})

export default router

import { PrismaClient } from '@prisma/client'
import perfStats from './perfStats.js'

// Reuse the same client instance across the app.
//
// `log: [{ emit: 'event', level: 'query' }]` makes Prisma emit a `query`
// event per executed query so the perf-stats module can sample durations
// without having to patch every call site. Only the duration is read —
// the SQL and params are deliberately dropped at the hook layer so no
// customer data leaves this process.
const prisma = new PrismaClient({
  log: [{ emit: 'event', level: 'query' }],
})

perfStats.attachPrismaHook(prisma)

export default prisma

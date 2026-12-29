# TOCA

E-commerce site for TOCA, a South African fragrance brand (formerly O'luhle Scents).
One Express server serves the storefront, the admin portal and the API.

## Layout

| Path | What it is |
|---|---|
| `*.html`, `css/`, `js/` | Storefront: static pages and scripts. The server adds SEO metadata at request time (`server/src/seo`). |
| `images/`, `assets/` | Storefront media. `images/` also receives admin uploads (products, site, journal, campaigns, testimonials). |
| `admin-dashboard/` | Admin portal (React + Vite). Built to `admin-dashboard/dist`, served at `/admin`. |
| `server/` | Express API, Prisma schema and migrations, scripts, tests. |
| `server/scripts/` | Seeds, one-off backfills, database setup and smoke tests. |
| `server/pgdata/` | The project-local PostgreSQL 18 data directory (port 5437). |
| `extra/` | Source catalogues and price lists (PDF). Not served. |
| `invoices/`, `quotes/`, `uploads/` | Files the server generates or receives at runtime. |
| `docs/` | Guides (SEO, POPIA, SARS), design references (`docs/design`) and archived prompts. |

## Running locally

Requires Node.js and PostgreSQL 18 installed at `C:\Program Files\PostgreSQL\18`.

```sh
npm install                       # repo root: copies Bootstrap's grid CSS into css/
cd server
cp .env.example .env              # then fill in the values
npm install
npm run db:init                   # first time only: creates server/pgdata and starts it
node scripts/create_project_db.js # first time only: creates the toca database
npm run db:start                  # later runs: starts Postgres on port 5437
npx prisma migrate deploy
npm start                         # http://localhost:3000
```

On a new database, also run `node scripts/seed_chart_of_accounts.js`: the finance module needs the chart of accounts. The other seed scripts are in `server/scripts`.

Use `npm start`, not `npm run dev`. The project sits in OneDrive, and `--watch` restarts in a loop when OneDrive touches files.

Admin portal:

```sh
cd admin-dashboard
npm install
npm run build   # the server serves the build at http://localhost:3000/admin
npm run dev     # or a Vite dev server that proxies /api to port 3000
```

## Checks

```sh
cd server && npm run test:seo       # SEO rendering tests
cd admin-dashboard && npm run lint  # ESLint
cd admin-dashboard && npm run build
```

`server/scripts/smoke-*.js`, `test-auth-rbac.js` and `test-coupons.js` exercise a running server and write test records, so point them at a test database.

## Conventions

- Database changes go through Prisma migrations (`server/prisma/migrations`). Don't use `prisma db push`.
- New admin API routes use `requirePerm` from `server/src/middleware/auth.js`.
- The database encoding is WIN1252, so text outside that character set (Cyrillic, emoji and so on) can't be stored.
- After code changes, refresh the knowledge graph: `graphify update .`

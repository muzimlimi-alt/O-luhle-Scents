# Deploying TOCA to Render

TOCA runs as **one Node web service** (Express) that serves the storefront, the
admin dashboard (`/admin`) and the API, backed by a **free external PostgreSQL**
(Neon or Supabase) and a **persistent disk** for uploaded files.

**Cost of this setup:** one Render **Starter** web service (~$7/mo — it includes
the persistent disk and stays always-on so the cron jobs run) plus a **free**
Neon/Supabase database. Render's own managed database is deliberately *not* used
(its free tier is deleted after 30 days).

This guide takes you from the repo to a live site. You do the Render dashboard
clicks and paste your own secrets; everything the code needs is already wired to
environment variables.

> **Written for:** you (the project owner), doing this once, by hand.

---

## What's in the repo for this

| File | Purpose |
|---|---|
| `render.yaml` | Blueprint: the web service, the persistent disk, and all non-secret env vars (the database is external — Neon/Supabase). |
| `server/.env.example` | Every environment variable the server reads, documented. |
| `server/scripts/clean-production.mjs` | Empties transactional/test/customer tables, **keeps** catalogue + config + content. Dry-run by default. |
| `server/src/lib/paths.js` | Routes uploads/invoices/reports to `DATA_ROOT` (the persistent disk) — locally it's still the repo root, so nothing changes in dev. |

---

## Before you start

- A **Render account** with your GitHub repo connected.
- A free **Neon** (neon.tech) **or Supabase** (supabase.com) account for the database.
- Your **PayFast** merchant credentials (start in sandbox).
- **SMTP** credentials for transactional email (or set them later in admin → Settings).
- Optional: your **custom domain** and **Courier Guy** API key.
- Locally: the **PostgreSQL client tools** (`pg_dump`, `pg_restore`, `psql`) — you already have these from your dev setup.

**Costs:** the Render web service is a **Starter** plan (~$7/mo) — required because it uses a persistent disk and runs in-process cron jobs that only fire while always-on. The database is **free** on Neon/Supabase. Review `region`/`plan` in `render.yaml` before applying.

---

## Step 1 — Push the deploy config

`render.yaml` is already on `main`. Make sure your branch is pushed:

```bash
git push origin main
```

---

## Step 2 — Create the free database

1. **Neon:** create a project (choose a region near your users). Copy the **connection string** — it looks like `postgresql://user:pass@ep-xxx.eu-central-1.aws.neon.tech/neondb?sslmode=require`.
   **Supabase:** create a project, then **Project Settings → Database → Connection string (URI)**; append `?sslmode=require` if not present.
2. Keep this string handy — it's your `DATABASE_URL` in the next step. It must include SSL (`?sslmode=require`).

---

## Step 3 — Create the Blueprint

1. In Render: **New → Blueprint**, pick this repo, and apply.
2. Render reads `render.yaml` and creates the **toca** web service and the **toca-data** disk mounted at `/var/data` (no database — you're using the external one).
3. Render **prompts for the `sync: false` variables** during apply. At minimum paste **`DATABASE_URL`** (from Step 2) now, so the first build's `prisma migrate deploy` can create the schema. You can add the rest in Step 4.
4. The first build runs `prisma migrate deploy`, creating an **empty** schema in your Neon/Supabase database. The first deploy comes up with an empty catalogue — that's expected; Step 5 loads your data.

---

## Step 4 — Set the secret environment variables

In the **toca** service → **Environment**, fill in every var marked `sync: false`
in `render.yaml`. `JWT_SECRET` is generated automatically; `DATABASE_URL` you
already pasted in Step 3.

| Variable | Set to |
|---|---|
| `SERVER_URL` | Your service URL, e.g. `https://toca.onrender.com` (then your domain later) |
| `FRONTEND_URL` | Same as `SERVER_URL` (the storefront is same-origin) |
| `PUBLIC_SITE_URL` | Same as `SERVER_URL` — used in canonical tags, sitemap, JSON-LD |
| `PAYFAST_SANDBOX` | `true` to start, `false` when you go live |
| `PAYFAST_MERCHANT_ID` / `_KEY` / `_PASSPHRASE` | From your PayFast account |
| `EMAIL_HOST` / `_PORT` / `_USER` / `_PASS` / `_FROM` | Your SMTP details (or set in admin later) |
| `CONTACT_EMAIL` | Inbox for storefront contact-form messages |
| `TCG_API_KEY`, `TCG_WEBHOOK_SECRET` | Courier Guy (optional) |
| `SEO_LOGO_URL`, `GOOGLE_SITE_VERIFICATION` | Optional |

Save — Render redeploys.

---

## Step 5 — Load your data (clean start, content preserved)

Goal: bring over your **catalogue, settings, content, journal, legal policies,
gift sets, shipping/tax config** — but **none** of the dummy/test/transactional
data (customers, orders, payments, invoices, carts, logs, analytics).

You do this on a **clone** of your dev database so the live `toca` is never
touched, then restore the cleaned result into Render.

> **Version note:** use a `pg_dump`/`pg_restore` whose major version **matches
> the Render database** (`postgresMajorVersion` in `render.yaml`, 16 by default).
> If your local client is newer, either set the Render database to the newest
> version Render offers and use the matching client, or use the plain-SQL path
> and strip newer-only `SET` lines (see 4e).

### 4a. Clone your dev DB (never touch live `toca`)

With your local cluster running on port 5437:

```bash
PGBIN="/c/Program Files/PostgreSQL/18/bin"
"$PGBIN/createdb" -p 5437 -U postgres -T template0 \
  -E WIN1252 --lc-collate="English_South Africa.1252" --lc-ctype="English_South Africa.1252" toca_prep
"$PGBIN/pg_dump" -p 5437 -U postgres -Fc toca | "$PGBIN/pg_restore" -p 5437 -U postgres --no-owner --no-privileges -d toca_prep
```

### 4b. Clean the clone (dry run first)

```bash
cd server
DATABASE_URL="postgresql://postgres:postgres@localhost:5437/toca_prep" node scripts/clean-production.mjs        # review the KEEP/WIPE counts
DATABASE_URL="postgresql://postgres:postgres@localhost:5437/toca_prep" node scripts/clean-production.mjs --yes   # execute
```

Check the printed **KEEP** counts (products, global_settings, journal_articles,
legal_policies, collections, bundle_items, shipping_methods, testimonials…) look
right, and the **WIPE** tables are all `0`.

### 4c. Point at the database

Use your **Neon/Supabase connection string** from Step 2 (the same value as
`DATABASE_URL`). Call it `$DB_URL` below. Both providers accept external
connections from your machine, so `psql`/`pg_restore` work directly.

### 4d. Restore into the database (custom-format — recommended)

A full dump recreates foreign keys **after** loading data, so there are no
load-order problems:

```bash
"$PGBIN/pg_dump" -p 5437 -U postgres -Fc --no-owner --no-privileges toca_prep > toca-prod.dump

# Reset the Render schema (Prisma will no-op on next deploy since the dump
# carries the applied-migrations table), then restore:
psql "$DB_URL" -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'
"$PGBIN/pg_restore" --no-owner --no-privileges -d "$DB_URL" toca-prod.dump
```

### 4e. Plain-SQL alternative (if client/server versions differ)

```bash
"$PGBIN/pg_dump" -p 5437 -U postgres --no-owner --no-privileges toca_prep > toca-prod.sql
# Strip SET lines that only newer servers understand (safe to remove):
grep -vE '^SET (transaction_timeout|restrict_nonsystem_relation_kind)' toca-prod.sql > toca-prod.clean.sql
psql "$DB_URL" -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public;'
psql "$DB_URL" -f toca-prod.clean.sql
```

Your existing **admin logins carry over** (password hashes are preserved), so you
can sign in to `/admin` immediately. Your product/content images are committed in
git and ship with the build; new uploads from here on land on the persistent disk.

---

## Step 6 — Go live

1. **Custom domain:** toca service → **Settings → Custom Domains**, add your domain, point DNS as Render instructs. Then update `SERVER_URL`, `FRONTEND_URL`, `PUBLIC_SITE_URL` to the domain and redeploy.
2. **PayFast:** in the PayFast portal, set the ITN/notify URL to `https://<your-domain>/api/webhooks/payfast`. Flip `PAYFAST_SANDBOX` to `false` and paste live keys when ready.
3. **Courier Guy webhook** (if used): register `https://<your-domain>/api/webhooks/tcg?token=<TCG_WEBHOOK_SECRET>`.
4. **Email:** send yourself a real register → verify and a test order to confirm SMTP works end-to-end.
5. **Health check:** `https://<your-domain>/api/health` should return `{"status":"ok"}`.

---

## Ongoing deploys

Push to `main` → Render rebuilds and redeploys automatically. Each build runs
`prisma migrate deploy`, so new migrations apply on deploy. The persistent disk
and the database survive deploys; only the build filesystem is rebuilt.

---

## Notes & gotchas

- **Uploads must stay on the disk.** `DATA_ROOT=/var/data` is set in `render.yaml`. Don't unset it, or uploaded files (new product images, proof-of-payment, invoices, reports) will vanish on the next deploy.
- **Single instance.** The persistent disk ties the service to one instance — don't scale the web service horizontally without first moving uploads to object storage.
- **Crons need always-on.** The in-process schedulers (reservation sweeps, payment reminders, promotions, retention) only run while the paid instance is up.
- **Secrets never go in git.** `server/.env` is git-ignored; keep it that way (this repo is public).
- **WIN1252 → UTF-8.** Render's database is UTF-8; the dump/restore converts losslessly and actually resolves the dev-only non-Latin-text issue.

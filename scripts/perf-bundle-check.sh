#!/usr/bin/env bash
# Admin SPA bundle-size budget check — enforces docs/perf/budgets.md.
#
# Compares the gzipped size of every file under admin-dashboard/dist/assets/
# against the budget. The initial entry chunk (matched by index.html's
# <script type="module" src=…>) is compared to the "initial JS" budget;
# every other chunk is compared to the "per lazy route chunk" budget.
#
# Exits 0 when everything is within budget, 1 on any breach.
#
# Run locally:
#   (cd admin-dashboard && npm run build) && bash scripts/perf-bundle-check.sh
#
# In CI (.github/workflows/perf-ci.yml) this runs after npm run build.

set -euo pipefail

DIST="admin-dashboard/dist"
INITIAL_BUDGET_KB=250
CHUNK_BUDGET_KB=80

if [[ ! -d "$DIST/assets" ]]; then
  echo "perf-bundle-check: $DIST/assets not found — did you run the admin build?" >&2
  exit 2
fi

# Find the entry chunk referenced from the built index.html.
ENTRY=$(grep -oE 'assets/[A-Za-z0-9._-]+\.js' "$DIST/index.html" | head -1)
if [[ -z "$ENTRY" ]]; then
  echo "perf-bundle-check: couldn't find the entry script in $DIST/index.html" >&2
  exit 2
fi
echo "perf-bundle-check: entry chunk = $ENTRY (budget ${INITIAL_BUDGET_KB} KB gzip)"

FAIL=0
for f in "$DIST"/assets/*.js; do
  base=$(basename "$f")
  # Gzip size: pipe the file into gzip -9 and count bytes.
  gz=$(gzip -9c "$f" | wc -c | tr -d ' ')
  gz_kb=$(( (gz + 1023) / 1024 ))

  if [[ "assets/$base" == "$ENTRY" ]]; then
    budget=$INITIAL_BUDGET_KB
    label="initial"
  else
    budget=$CHUNK_BUDGET_KB
    label="lazy"
  fi

  if (( gz_kb > budget )); then
    printf 'FAIL %-7s %-40s %4d KB (budget %d KB)\n' "$label" "$base" "$gz_kb" "$budget"
    FAIL=1
  else
    printf 'ok   %-7s %-40s %4d KB (budget %d KB)\n' "$label" "$base" "$gz_kb" "$budget"
  fi
done

if (( FAIL )); then
  echo "perf-bundle-check: one or more bundles exceeded their budget" >&2
  exit 1
fi
echo "perf-bundle-check: all admin bundles within budget"

# Phase 5 F5.3 — surface the 10 heaviest chunks so a CI log line catches
# unexpected growth (a vendor slip, a lazy chunk brushing its budget)
# even when everything is still technically within limits.
echo
echo "Top 10 chunks by gzip size:"
for f in "$DIST"/assets/*.js; do
  gz=$(gzip -9c "$f" | wc -c | tr -d ' ')
  printf '%12d  %s\n' "$gz" "$(basename "$f")"
done | sort -nr | head -10 | awk '{printf "  %7.2f KB  %s\n", $1/1024, $2}'

#!/usr/bin/env bash
set -euo pipefail

# Sync local catalog.db from upstream imas-music-metadata CSVs (with overrides).
# Preserves existing releases.id and release_bindings via in-place UPSERT;
# updating catalog.db and series_order.csv automatically invalidates the running
# Next.js server's snapshot cache so it re-merges with local Navidrome.
#
# Usage:
#   ./scripts/sync-catalog.sh           # Import currently checked-out submodule data
#   ./scripts/sync-catalog.sh --remote  # Fetch latest origin/main of submodule first

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SUBMODULE_DIR="$ROOT_DIR/packages/imas-music-metadata"
PYTHON_BIN="${PYTHON_BIN:-python3}"

PULL_REMOTE=0
for arg in "$@"; do
  case "$arg" in
    --remote) PULL_REMOTE=1 ;;
    -h|--help)
      sed -n '3,11p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 1
      ;;
  esac
done

cd "$ROOT_DIR"

# Read DISCOGRAPHY_DB_PATH from .env.local if not explicitly passed in environment
if [[ -z "${DISCOGRAPHY_DB_PATH:-}" && -f "$ROOT_DIR/.env.local" ]]; then
  ENV_DB_PATH="$(grep -E '^[[:space:]]*DISCOGRAPHY_DB_PATH=' "$ROOT_DIR/.env.local" | tail -n 1 | sed -E 's/^[[:space:]]*DISCOGRAPHY_DB_PATH=//; s/^["'\'']|["'\'']$//g' || true)"
  if [[ -n "$ENV_DB_PATH" ]]; then
    DISCOGRAPHY_DB_PATH="$ENV_DB_PATH"
  fi
fi

DB_PATH="${DISCOGRAPHY_DB_PATH:-./data/catalog.db}"

if [[ ! -d "$SUBMODULE_DIR/data" ]]; then
  echo "==> Initializing metadata submodule..."
  git submodule update --init --recursive packages/imas-music-metadata
fi

if [[ "$PULL_REMOTE" -eq 1 ]]; then
  echo "==> Fetching latest upstream imas-music-metadata (origin/main)..."
  git -C "$SUBMODULE_DIR" fetch origin main
  git -C "$SUBMODULE_DIR" checkout --detach FETCH_HEAD
fi

META_REV="$(git -C "$SUBMODULE_DIR" rev-parse --short HEAD 2>/dev/null || echo unknown)"
echo "==> Importing metadata (${META_REV}) into ${DB_PATH}..."

"$PYTHON_BIN" "$SUBMODULE_DIR/scripts/import-csv-to-db.py" \
  --data "$SUBMODULE_DIR/data" \
  --db "$DB_PATH" \
  --apply-overrides \
  --record-sync-run

echo "==> Catalog sync complete (${META_REV})."

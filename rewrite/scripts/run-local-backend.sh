#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd -P)
[ -f "$root/rewrite/.env" ] || { printf 'Missing local rewrite/.env.\n' >&2; exit 1; }
set -a
. "$root/rewrite/.env"
set +a
: "${SIGAP_REWRITE_DB_PASSWORD:?Missing local database password}"
export SIGAP_ENV=local
export SIGAP_BIND_ADDRESS=127.0.0.1:3001
export SIGAP_WEB_ORIGIN=http://127.0.0.1:5173
export SIGAP_DATABASE_URL="postgres://sigap_rewrite_dev:${SIGAP_REWRITE_DB_PASSWORD}@127.0.0.1:55432/sigap_rewrite_dev"
exec cargo run --manifest-path "$root/rewrite/backend/Cargo.toml" --offline --locked

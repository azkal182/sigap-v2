#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")/../.." && pwd -P)
rewrite_dir="$root/rewrite"
env_file="$rewrite_dir/.env"
compose_file="$rewrite_dir/compose.yaml"

usage() {
  cat <<'EOF'
Usage: dev-local.sh [--migrate-only] [--no-migrate]

Starts the local rewrite stack (PostgreSQL db-rewrite, SQLx migrations,
Rust backend on 127.0.0.1:3001, and Vite frontend on 127.0.0.1:5173).
EOF
}

migrate_only=false
run_migrate=true

while [ "$#" -gt 0 ]; do
  case "$1" in
    --migrate-only)
      migrate_only=true
      ;;
    --no-migrate)
      run_migrate=false
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      printf 'Unknown option: %s\n' "$1" >&2
      usage >&2
      exit 2
      ;;
  esac
  shift
done

if [ ! -f "$env_file" ]; then
  printf 'Missing %s. Copy rewrite/.env.example to rewrite/.env and set local DB passwords first.\n' "$env_file" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
. "$env_file"
set +a

[ -n "${SIGAP_MEMBER_API_BASE_URL:-}" ] || unset SIGAP_MEMBER_API_BASE_URL
[ -n "${SIGAP_MEMBER_API_KEY:-}" ] || unset SIGAP_MEMBER_API_KEY
[ -n "${SIGAP_METRICS_TOKEN:-}" ] || unset SIGAP_METRICS_TOKEN

: "${SIGAP_REWRITE_DB_PASSWORD:?Set SIGAP_REWRITE_DB_PASSWORD in rewrite/.env}"
db_port="${SIGAP_REWRITE_DB_PORT:-55432}"

export SIGAP_ENV=local
export SIGAP_BIND_ADDRESS=127.0.0.1:3001
export SIGAP_WEB_ORIGIN=http://127.0.0.1:5173
export SIGAP_DATABASE_URL="postgres://sigap_rewrite_dev:${SIGAP_REWRITE_DB_PASSWORD}@127.0.0.1:${db_port}/sigap_rewrite_dev"

echo "==> Starting PostgreSQL (db-rewrite on 127.0.0.1:${db_port})..."
docker compose --env-file "$env_file" -f "$compose_file" up -d db-rewrite

echo "==> Waiting for db-rewrite readiness..."
ready=false
for _ in $(seq 1 30); do
  if docker compose --env-file "$env_file" -f "$compose_file" exec -T db-rewrite \
    pg_isready -U sigap_rewrite_dev -d sigap_rewrite_dev >/dev/null 2>&1; then
    ready=true
    break
  fi
  sleep 1
done

if [ "$ready" != "true" ]; then
  printf 'ERROR: db-rewrite did not become ready within 30 seconds.\n' >&2
  exit 1
fi

if [ "$run_migrate" = "true" ]; then
  echo "==> Applying SQLx migrations to local db-rewrite..."
  cargo run --manifest-path "$rewrite_dir/backend/Cargo.toml" --offline --locked -- migrate
fi

if [ "$migrate_only" = "true" ]; then
  exit 0
fi

backend_pid=""
frontend_pid=""

cleanup() {
  local exit_code=$?
  trap - INT TERM EXIT
  for pid in "$frontend_pid" "$backend_pid"; do
    if [ -n "$pid" ] && kill -0 "$pid" >/dev/null 2>&1; then
      kill -TERM "$pid" >/dev/null 2>&1 || true
    fi
  done
  wait >/dev/null 2>&1 || true
  exit "$exit_code"
}
trap cleanup INT TERM EXIT

echo "==> Starting Rust backend (http://127.0.0.1:3001)..."
bash "$rewrite_dir/scripts/run-local-backend.sh" &
backend_pid=$!

echo "==> Starting Vite frontend (http://127.0.0.1:5173)..."
pnpm --dir "$rewrite_dir/frontend" run dev &
frontend_pid=$!

echo "==> SIGAP Rewrite local dev stack running. Press Ctrl+C to stop."
wait -n "$backend_pid" "$frontend_pid"

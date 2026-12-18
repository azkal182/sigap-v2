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

bind_addr="${SIGAP_BIND_ADDRESS:-127.0.0.1:3001}"
bind_host="${bind_addr%:*}"
bind_port="${bind_addr##*:}"
web_origin="${SIGAP_WEB_ORIGIN:-http://127.0.0.1:5173}"

export SIGAP_ENV=local
export SIGAP_BIND_ADDRESS="$bind_addr"
export SIGAP_WEB_ORIGIN="$web_origin"
export SIGAP_BACKEND_ORIGIN="${SIGAP_BACKEND_ORIGIN:-http://${bind_addr}}"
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

kill_tree() {
  local pid="$1"
  [ -n "$pid" ] || return 0
  if kill -0 -- -"$pid" >/dev/null 2>&1; then
    kill -TERM -- -"$pid" >/dev/null 2>&1 || true
  elif kill -0 "$pid" >/dev/null 2>&1; then
    kill -TERM "$pid" >/dev/null 2>&1 || true
  fi
}

cleanup() {
  local exit_code=$?
  trap - INT TERM EXIT
  kill_tree "$frontend_pid"
  kill_tree "$backend_pid"
  for _ in $(seq 1 20); do
    local alive=0
    for pid in "$frontend_pid" "$backend_pid"; do
      if [ -n "$pid" ] && { kill -0 -- -"$pid" >/dev/null 2>&1 || kill -0 "$pid" >/dev/null 2>&1; }; then
        alive=1
      fi
    done
    [ "$alive" = 0 ] && break
    sleep 0.1
  done
  for pid in "$frontend_pid" "$backend_pid"; do
    if [ -n "$pid" ]; then
      kill -KILL -- -"$pid" >/dev/null 2>&1 || kill -KILL "$pid" >/dev/null 2>&1 || true
    fi
  done
  wait >/dev/null 2>&1 || true
  exit "$exit_code"
}
trap cleanup INT TERM EXIT

check_port_free() {
  local host="$1" port="$2" label="$3" hint="$4"
  if python3 - "$host" "$port" <<'PY'
import socket, sys
s = socket.socket()
s.settimeout(0.5)
try:
    s.connect((sys.argv[1], int(sys.argv[2])))
    sys.exit(0)
except OSError:
    sys.exit(1)
finally:
    s.close()
PY
  then
    printf 'ERROR: Port %s:%s (%s) sudah dipakai oleh proses lain. Hentikan proses lama terlebih dahulu (mis. %s).\n' \
      "$host" "$port" "$label" "$hint" >&2
    exit 1
  fi
}

check_port_free "$bind_host" "$bind_port" "sigap-backend" "lsof -i :$bind_port atau pkill -f sigap-backend"
check_port_free 127.0.0.1 5173 "Vite frontend" "pkill -f 'vite.*5173|pnpm.*dev'"

echo "==> Starting Rust backend (http://${bind_addr})..."
setsid bash "$rewrite_dir/scripts/run-local-backend.sh" &
backend_pid=$!

echo "==> Starting Vite frontend (http://127.0.0.1:5173)..."
setsid pnpm --dir "$rewrite_dir/frontend" run dev &
frontend_pid=$!

echo "==> SIGAP Rewrite local dev stack running. Press Ctrl+C to stop."
wait -n "$backend_pid" "$frontend_pid"

#!/usr/bin/env bash
# Isolated synthetic Compose verification. Removes only this unique project.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd -P)
project="sigap-f0-check-$$"
export SIGAP_REWRITE_DB_PASSWORD=synthetic_rewrite_only
export SIGAP_LEGACY_COPY_DB_PASSWORD=synthetic_legacy_only
export SIGAP_SHADOW_DB_PASSWORD=synthetic_shadow_only
read -r SIGAP_REWRITE_DB_PORT SIGAP_LEGACY_COPY_DB_PORT SIGAP_SHADOW_DB_PORT < <(python3 - <<'PY'
import socket
sockets = [socket.socket() for _ in range(3)]
for sock in sockets:
    sock.bind(('127.0.0.1', 0))
print(*(sock.getsockname()[1] for sock in sockets))
PY
)
export SIGAP_REWRITE_DB_PORT SIGAP_LEGACY_COPY_DB_PORT SIGAP_SHADOW_DB_PORT
compose=(docker compose -p "$project" -f "$root/compose.yaml" --profile migration --profile shadow)
cleanup() { "${compose[@]}" down --volumes --remove-orphans >/dev/null 2>&1 || true; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
"${compose[@]}" up -d --wait --wait-timeout 90 >/dev/null
for spec in 'db-rewrite sigap_rewrite_dev' 'db-legacy-copy sigap_legacy_copy' 'db-shadow sigap_shadow_test'; do
  read -r service db <<< "$spec"
  actual=$("${compose[@]}" exec -T "$service" psql -U "$db" -d "$db" -tAc 'SELECT current_database()')
  [ "$actual" = "$db" ] || { printf 'Unexpected database target.\n' >&2; exit 1; }
  binding=$(docker port "$("${compose[@]}" ps -q "$service")" 5432/tcp)
  case "$binding" in 127.0.0.1:*) ;; *) printf 'Unexpected network binding.\n' >&2; exit 1 ;; esac
done
printf 'F0 Compose: PostgreSQL 16 startup, health, separate databases and loopback bindings passed.\n'

#!/usr/bin/env bash
# Synthetic integration test: creates and removes only its own disposable database.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/.." && pwd -P)
image=${SIGAP_TEST_POSTGRES_IMAGE:-postgres:17-alpine}
case "$image" in postgres:16|postgres:17-alpine) ;; *) printf 'Unsupported test image.\n' >&2; exit 2 ;; esac
docker image inspect "$image" >/dev/null 2>&1 || { printf 'Test image is not available locally.\n' >&2; exit 1; }
work_dir=$(mktemp -d "${TMPDIR:-/tmp}/sigap-f0-test.XXXXXX")
container_id=''
server_pid=''
cleanup() {
  if [ -n "$server_pid" ]; then kill "$server_pid" >/dev/null 2>&1 || true; wait "$server_pid" 2>/dev/null || true; fi
  if [ -n "$container_id" ]; then docker rm -f "$container_id" >/dev/null 2>&1 || true; fi
  rm -rf -- "$work_dir"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

container_id=$(docker run -d --rm -p 127.0.0.1::5432 --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=128m \
  -e POSTGRES_USER=sigap_test -e POSTGRES_PASSWORD=synthetic_test_only -e POSTGRES_DB=sigap_test \
  --label sigap.f0-test=ephemeral "$image")
ready=0
for _ in $(seq 1 60); do
  if docker exec "$container_id" pg_isready -U sigap_test -d sigap_test >/dev/null 2>&1; then ready=1; break; fi
  sleep 1
done
[ "$ready" = 1 ] || { printf 'Test database unavailable.\n' >&2; exit 1; }
db_address=$(docker port "$container_id" 5432/tcp)
case "$db_address" in 127.0.0.1:*) ;; *) printf 'Unexpected database binding.\n' >&2; exit 1 ;; esac
backend_port=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')
(cd "$root/backend" && cargo build --offline --locked >"$work_dir/build.out" 2>"$work_dir/build.err")
target_dir=$(cd "$root/backend" && cargo metadata --offline --no-deps --format-version 1 | python3 -c 'import json,sys; print(json.load(sys.stdin)["target_directory"])')
for _ in 1 2; do
  SIGAP_ENV=test SIGAP_DATABASE_URL="postgres://sigap_test:synthetic_test_only@$db_address/sigap_test" \
    "$target_dir/debug/sigap-backend" migrate >"$work_dir/migrate.out" 2>"$work_dir/migrate.err"
done
count=$(docker exec "$container_id" psql -U sigap_test -d sigap_test -tAc 'SELECT count(*) FROM _sqlx_migrations WHERE success AND version = 20261129000000')
[ "$count" = 1 ] || { printf 'Unexpected migration state.\n' >&2; exit 1; }
checksum=$(docker exec "$container_id" psql -U sigap_test -d sigap_test -tAc "SELECT encode(checksum, 'hex') FROM _sqlx_migrations WHERE version = 20261129000000")
docker exec "$container_id" psql -U sigap_test -d sigap_test -c "UPDATE _sqlx_migrations SET checksum = decode('00', 'hex') WHERE version = 20261129000000" >/dev/null
if SIGAP_ENV=test SIGAP_DATABASE_URL="postgres://sigap_test:synthetic_test_only@$db_address/sigap_test" \
  "$target_dir/debug/sigap-backend" migrate >"$work_dir/migrate-invalid.out" 2>"$work_dir/migrate-invalid.err"; then
  printf 'Changed migration checksum was accepted.\n' >&2; exit 1
fi
docker exec "$container_id" psql -U sigap_test -d sigap_test -c "UPDATE _sqlx_migrations SET checksum = decode('$checksum', 'hex') WHERE version = 20261129000000" >/dev/null
SIGAP_ENV=test SIGAP_BIND_ADDRESS="127.0.0.1:$backend_port" \
  SIGAP_DATABASE_URL="postgres://sigap_test:synthetic_test_only@$db_address/sigap_test" \
  SIGAP_METRICS_TOKEN=synthetic_token_12345678901234567890 \
  "$target_dir/debug/sigap-backend" >"$work_dir/server.out" 2>"$work_dir/server.err" &
server_pid=$!
live=0
for _ in $(seq 1 60); do
  if curl -fsS "http://127.0.0.1:$backend_port/health/live" -o "$work_dir/live.json"; then live=1; break; fi
  if ! kill -0 "$server_pid" 2>/dev/null; then printf 'Backend failed to start.\n' >&2; exit 1; fi
  sleep 1
done
[ "$live" = 1 ] || { printf 'Backend did not become live.\n' >&2; exit 1; }
code=$(curl -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:$backend_port/internal/metrics")
[ "$code" = 401 ] || { printf 'Metrics endpoint accepted an unauthenticated request.\n' >&2; exit 1; }
curl -fsS -H 'Authorization: Bearer synthetic_token_12345678901234567890' \
  "http://127.0.0.1:$backend_port/internal/metrics" -o "$work_dir/metrics.txt"
python3 - "$work_dir/metrics.txt" <<'PY'
import pathlib, sys
metrics = pathlib.Path(sys.argv[1]).read_text()
assert 'http_server_requests_total' in metrics
assert 'http_server_request_duration_seconds_bucket' in metrics
assert 'synthetic_token' not in metrics
PY
curl -fsS -H 'traceparent: 00-11111111111111111111111111111111-2222222222222222-01' -D "$work_dir/trace-headers" \
  "http://127.0.0.1:$backend_port/health/live" -o /dev/null
python3 - "$work_dir/trace-headers" <<'PY'
import pathlib, re, sys
headers = pathlib.Path(sys.argv[1]).read_text().lower()
assert re.search(r'traceparent: 00-11111111111111111111111111111111-[0-9a-f]{16}-01', headers)
PY
curl -fsS -H 'x-request-id: 00000000-0000-4000-8000-000000000001' -D "$work_dir/headers" \
  "http://127.0.0.1:$backend_port/health/ready" -o "$work_dir/ready.json"
python3 - "$work_dir/ready.json" "$work_dir/headers" <<'PY'
import json, pathlib, sys
body = json.loads(pathlib.Path(sys.argv[1]).read_text())
headers = pathlib.Path(sys.argv[2]).read_text().lower()
assert body['data']['status'] == 'ready'
assert body['meta']['requestId'] == '00000000-0000-4000-8000-000000000001'
assert 'x-request-id: 00000000-0000-4000-8000-000000000001' in headers
PY
docker stop "$container_id" >/dev/null
container_id=''
code=$(curl -sS -o "$work_dir/failure.json" -w '%{http_code}' "http://127.0.0.1:$backend_port/health/ready")
[ "$code" = 503 ] || { printf 'Expected readiness to fail after database stops.\n' >&2; exit 1; }
python3 - "$work_dir/failure.json" <<'PY'
import json, pathlib, sys
body = json.loads(pathlib.Path(sys.argv[1]).read_text())
assert body['error']['code'] == 'SERVICE_UNAVAILABLE'
assert 'postgres://' not in str(body)
PY
curl -fsS "http://127.0.0.1:$backend_port/health/live" -o /dev/null
curl -fsS -H 'Authorization: Bearer synthetic-secret-marker' \
  "http://127.0.0.1:$backend_port/health/live?token=synthetic-query-marker" -o /dev/null
kill -TERM "$server_pid"
wait "$server_pid"
server_pid=''
python3 - "$work_dir/server.err" <<'PY'
import json, pathlib, sys
raw = pathlib.Path(sys.argv[1]).read_text()
assert all(marker not in raw for marker in ('synthetic-secret-marker', 'synthetic-query-marker', 'synthetic_token_12345678901234567890'))
events = [json.loads(line) for line in raw.splitlines()]
requests = [event for event in events if event.get('event') == 'http.request.completed']
assert requests and any(event['http_status'] == 503 for event in requests)
for event in requests:
    assert event['http_route'] in ('/health/live', '/health/ready', '/internal/metrics')
    assert isinstance(event['duration_ms'], int) and event['duration_ms'] >= 0
    assert all(event.get(field) for field in ('timestamp', 'service', 'environment', 'version', 'request_id'))
PY
printf 'F0 integration: migration replay/checksum, readiness, metrics authorization, trace correlation, redaction and SIGTERM passed.\n'

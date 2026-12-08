#!/usr/bin/env bash
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/.." && pwd -P)
work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-v1s.XXXXXX")
cid=''; pid=''
cleanup() {
  if [ -n "$pid" ]; then kill "$pid" >/dev/null 2>&1 || true; wait "$pid" 2>/dev/null || true; fi
  if [ -n "$cid" ]; then docker rm -f "$cid" >/dev/null 2>&1 || true; fi
  rm -rf -- "$work"
}
trap cleanup EXIT
cid=$(docker run -d --rm -p 127.0.0.1::5432 --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=128m -e POSTGRES_USER=sigap_test -e POSTGRES_PASSWORD=synthetic_test_only -e POSTGRES_DB=sigap_test postgres:16)
ready=0
for _ in $(seq 1 60); do if docker exec "$cid" pg_isready -U sigap_test -d sigap_test >/dev/null 2>&1; then ready=1; break; fi; sleep 1; done
[ "$ready" = 1 ]
addr=$(docker port "$cid" 5432/tcp)
case "$addr" in 127.0.0.1:*) ;; *) exit 1 ;; esac
port=$(python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1]);s.close()')
(cd "$root/backend" && cargo build --offline --locked >"$work/build.log" 2>&1)
target=$(cd "$root/backend" && cargo metadata --offline --no-deps --format-version 1 | python3 -c 'import json,sys;print(json.load(sys.stdin)["target_directory"])')
export SIGAP_ENV=test SIGAP_BIND_ADDRESS="127.0.0.1:$port" SIGAP_WEB_ORIGIN=http://127.0.0.1:5173
export SIGAP_METRICS_TOKEN=synthetic_token_12345678901234567890
export SIGAP_DATABASE_URL="postgres://sigap_test:synthetic_test_only@$addr/sigap_test"
"$target/debug/sigap-backend" migrate >"$work/migrate.log" 2>&1
docker exec -i "$cid" psql -U sigap_test -d sigap_test -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
INSERT INTO identity_roles(id,name) VALUES ('00000000-0000-4000-8000-000000000101','Synthetic');
INSERT INTO identity_users(id,username,display_name,password_hash,enabled,role_id) VALUES
 ('00000000-0000-4000-8000-000000000001','allowed','Synthetic','$2b$04$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2',true,'00000000-0000-4000-8000-000000000101'),
 ('00000000-0000-4000-8000-000000000002','partial','Synthetic','$2b$04$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2',true,'00000000-0000-4000-8000-000000000101'),
 ('00000000-0000-4000-8000-000000000003','denied','Synthetic','$2b$04$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2',true,'00000000-0000-4000-8000-000000000101');
INSERT INTO access_user_overrides VALUES
 ('00000000-0000-4000-8000-000000000001','feafdd6c-8915-4f54-9e7a-699284f4d201',true),
 ('00000000-0000-4000-8000-000000000002','feafdd6c-8915-4f54-9e7a-699284f4d201',true);
INSERT INTO academic_dormitories(id,name,group_scope) VALUES
 ('00000000-0000-4000-8000-000000000301','Synthetic A','PUTRA'),
 ('00000000-0000-4000-8000-000000000302','Synthetic B','PUTRI');
INSERT INTO access_user_dormitories VALUES
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000301'),
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000302'),
 ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000301');
INSERT INTO access_user_groups VALUES
 ('00000000-0000-4000-8000-000000000001','PUTRA'),
 ('00000000-0000-4000-8000-000000000001','PUTRI'),
 ('00000000-0000-4000-8000-000000000002','PUTRA');
INSERT INTO shadow_executions(id,domain,event_type,source_snapshot_id,source_version,status,comparison_status,attempts,occurred_at,received_at,processed_at,error_code,error_summary,compared_count,mismatch_count,worker_id) VALUES
 ('00000000-0000-4000-8000-000000008101','attendance','attendance.submit','snap-20261208','legacy-v1','SUCCEEDED','MATCH',1,now()-interval '20 minutes',now()-interval '19 minutes',now()-interval '19 minutes',NULL,NULL,25,0,'shadow-worker-1'),
 ('00000000-0000-4000-8000-000000008102','attendance','attendance.submit','snap-20261208','legacy-v1','SUCCEEDED','MISMATCH',1,now()-interval '15 minutes',now()-interval '14 minutes',now()-interval '14 minutes',NULL,NULL,25,2,'shadow-worker-1'),
 ('00000000-0000-4000-8000-000000008103','attendance','attendance.submit','snap-20261208','legacy-v1','FAILED','UNCOMPARED',3,now()-interval '10 minutes',now()-interval '9 minutes',now()-interval '8 minutes','DEPENDENCY_TIMEOUT','Target shadow DB timeout saat replay.',0,0,'shadow-worker-1'),
 ('00000000-0000-4000-8000-000000008104','attendance','attendance.correct','snap-20261208','legacy-v1','PENDING','UNCOMPARED',0,now()-interval '5 minutes',now()-interval '4 minutes',NULL,NULL,NULL,0,0,NULL),
 ('00000000-0000-4000-8000-000000008105','attendance','attendance.submit','snap-20261208','legacy-v1','SUCCEEDED','INTENTIONAL_DIFF',1,now()-interval '3 minutes',now()-interval '2 minutes',now()-interval '2 minutes',NULL,NULL,25,1,'shadow-worker-1');
SQL
"$target/debug/sigap-backend" >"$work/out" 2>"$work/log" & pid=$!
live=0
for _ in $(seq 1 60); do if curl -fsS "http://127.0.0.1:$port/health/live" -o /dev/null 2>/dev/null; then live=1; break; fi; if ! kill -0 "$pid" 2>/dev/null; then cat "$work/log" >&2; exit 1; fi; sleep 1; done
[ "$live" = 1 ]
node "$root/openapi/verify-v1s-runtime.mjs" "http://127.0.0.1:$port" "$cid"

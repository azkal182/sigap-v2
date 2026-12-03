#!/usr/bin/env bash
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/.." && pwd -P)
work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-v0.XXXXXX")
cid=''; pid=''
cleanup() {
  if [ -n "$pid" ]; then kill "$pid" >/dev/null 2>&1 || true; wait "$pid" 2>/dev/null || true; fi
  if [ -n "$cid" ]; then docker rm -f "$cid" >/dev/null 2>&1 || true; fi
  rm -rf -- "$work"
}
trap cleanup EXIT
cid=$(docker run -d --rm -p 127.0.0.1::5432 --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=128m -e POSTGRES_USER=sigap_test -e POSTGRES_PASSWORD=synthetic_test_only -e POSTGRES_DB=sigap_test postgres:17-alpine)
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
INSERT INTO access_user_overrides VALUES ('00000000-0000-4000-8000-000000000001','d46dc030-e2b3-4b6f-810e-764166edc715',true),('00000000-0000-4000-8000-000000000002','d46dc030-e2b3-4b6f-810e-764166edc715',true);
INSERT INTO academic_dormitories(id,name,group_scope) VALUES ('00000000-0000-4000-8000-000000000301','Synthetic A','PUTRA'),('00000000-0000-4000-8000-000000000302','Synthetic B','PUTRI');
INSERT INTO access_user_dormitories VALUES ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000301'),('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000302'),('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000301');
INSERT INTO access_user_groups VALUES ('00000000-0000-4000-8000-000000000001','PUTRA'),('00000000-0000-4000-8000-000000000001','PUTRI'),('00000000-0000-4000-8000-000000000002','PUTRA');
INSERT INTO access_admin_audit_events(id,actor_id,request_id,action,target_id,details,outcome) VALUES ('00000000-0000-4000-8000-000000000901','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000902','user.update','00000000-0000-4000-8000-000000000003','{"secret":"should-never-appear"}','success');
SQL
docker exec -i "$cid" psql -U sigap_test -d sigap_test -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
UPDATE identity_users SET all_dormitories=true WHERE username='allowed';
INSERT INTO access_permissions(id,resource,action) VALUES
('00000000-0000-4000-8000-000000000201','user','view'),('00000000-0000-4000-8000-000000000202','user','add'),('00000000-0000-4000-8000-000000000203','user','edit'),('00000000-0000-4000-8000-000000000204','role','add');
INSERT INTO access_user_overrides SELECT u.id,p.id,true FROM identity_users u CROSS JOIN access_permissions p WHERE u.username IN ('allowed','partial') AND p.resource IN ('user','role');
SQL
"$target/debug/sigap-backend" >"$work/out" 2>"$work/log" & pid=$!
live=0
for _ in $(seq 1 60); do if curl -fsS "http://127.0.0.1:$port/health/live" -o /dev/null 2>/dev/null; then live=1; break; fi; if ! kill -0 "$pid" 2>/dev/null; then cat "$work/log" >&2; exit 1; fi; sleep 1; done
[ "$live" = 1 ]
node "$root/openapi/verify-v0f-runtime.mjs" "http://127.0.0.1:$port" "$cid"

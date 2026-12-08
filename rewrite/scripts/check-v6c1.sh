#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd -P)
work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-v6c1.XXXXXX")
cid=''; pid=''
cleanup() {
  [ -n "$pid" ] && kill "$pid" >/dev/null 2>&1 || true
  [ -n "$cid" ] && docker rm -f "$cid" >/dev/null 2>&1 || true
  rm -rf -- "$work"
}
trap cleanup EXIT
port=$(node -e 'const s=require("net").createServer();s.listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')
cid=$(docker run -d --rm -p 127.0.0.1::5432 --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=512m -e POSTGRES_USER=sigap_test -e POSTGRES_PASSWORD=sigap_test -e POSTGRES_DB=sigap_test postgres:16)
pg_port=$(docker port "$cid" 5432/tcp | head -n1 | awk -F: '{print $NF}')
for _ in $(seq 1 60); do docker exec "$cid" pg_isready -U sigap_test -d sigap_test >/dev/null 2>&1 && break; sleep 1; done
export SIGAP_ENV=test SIGAP_BIND_ADDRESS="127.0.0.1:$port" SIGAP_DATABASE_URL="postgres://sigap_test:sigap_test@127.0.0.1:$pg_port/sigap_test" SIGAP_WEB_ORIGIN="http://127.0.0.1:5173"
target="${CARGO_TARGET_DIR:-$root/backend/target}"
(cd "$root/backend" && cargo build --offline --locked >/dev/null)
"$target/debug/sigap-backend" migrate >/dev/null
hash=$(python3 -c "import bcrypt; print(bcrypt.hashpw(b'IntPass123!', bcrypt.gensalt(rounds=12)).decode())" 2>/dev/null || echo '$2b$04$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2')
docker exec -i "$cid" psql -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test <<SQL >/dev/null
INSERT INTO identity_roles(id,name,legacy_can_edit) VALUES
 ('00000000-0000-4000-8000-000000000010','FULL_ADMIN',true),
 ('00000000-0000-4000-8000-000000000011','STAFF_PUTRA',true),
 ('00000000-0000-4000-8000-000000000012','NO_PERM',true);
INSERT INTO identity_users(id,role_id,username,display_name,password_hash,must_change_credentials,enabled,all_dormitories) VALUES
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000010','admin_full','Admin Penuh','$hash',false,true,true),
 ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000011','staff_putra','Petugas Putra','$hash',false,true,false),
 ('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000012','no_perm','Tanpa Izin','$hash',false,true,false);
INSERT INTO access_role_permissions(role_id,permission_id)
SELECT '00000000-0000-4000-8000-000000000010', id FROM access_permissions WHERE resource LIKE 'leadership%';
INSERT INTO access_role_permissions(role_id,permission_id)
SELECT '00000000-0000-4000-8000-000000000011', id FROM access_permissions WHERE resource IN ('leadership','leadership.list','leadership.term');
INSERT INTO academic_dormitories(id,name,group_scope) VALUES
 ('00000000-0000-4000-8000-000000000301','Asrama Putra','PUTRA'),
 ('00000000-0000-4000-8000-000000000302','Asrama Putri','PUTRI');
INSERT INTO access_user_groups VALUES
 ('00000000-0000-4000-8000-000000000001','PUTRA'),
 ('00000000-0000-4000-8000-000000000001','PUTRI'),
 ('00000000-0000-4000-8000-000000000002','PUTRA'),
 ('00000000-0000-4000-8000-000000000003','PUTRA');
INSERT INTO access_user_dormitories VALUES
 ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000301');
INSERT INTO academic_students(id,nis,name,group_scope,status,dormitory_id) VALUES
 ('00000000-0000-4000-8000-000000009001','2026001','Santri Putra 1','PUTRA','ACTIVE','00000000-0000-4000-8000-000000000301'),
 ('00000000-0000-4000-8000-000000009003','2026003','Santri Putra 2','PUTRA','ACTIVE','00000000-0000-4000-8000-000000000301'),
 ('00000000-0000-4000-8000-000000009002','2026002','Santri Putri 1','PUTRI','ACTIVE','00000000-0000-4000-8000-000000000302');
SQL
"$target/debug/sigap-backend" >"$work/out" 2>"$work/log" & pid=$!
live=0
for _ in $(seq 1 60); do if curl -fsS "http://127.0.0.1:$port/health/live" -o /dev/null 2>/dev/null; then live=1; break; fi; if ! kill -0 "$pid" 2>/dev/null; then cat "$work/log" >&2; exit 1; fi; sleep 1; done
[ "$live" = 1 ]
node "$root/openapi/verify-v6c1-runtime.mjs" "http://127.0.0.1:$port"

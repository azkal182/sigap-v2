#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd -P)
work=$(mktemp -d)
cid="" pid=""
trap '
  [ -n "$pid" ] && kill "$pid" 2>/dev/null && wait "$pid" 2>/dev/null || true
  [ -n "$cid" ] && docker rm -f "$cid" >/dev/null 2>&1 || true
  rm -rf "$work"
' EXIT
cid=$(docker run -d -p 127.0.0.1::5432 -e POSTGRES_USER=sigap_test -e POSTGRES_PASSWORD=sigap_test -e POSTGRES_DB=sigap_test --tmpfs /var/lib/postgresql/data:rw,size=256m postgres:16)
pg_port=$(docker port "$cid" 5432/tcp | head -n1 | awk -F: '{print $NF}')
for _ in $(seq 1 30); do docker exec "$cid" pg_isready -U sigap_test -d sigap_test >/dev/null 2>&1 && break; sleep 1; done
port=$(node -e "const n=require('net'),s=n.createServer();s.listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})")
export SIGAP_ENV=test SIGAP_BIND_ADDRESS="127.0.0.1:$port" SIGAP_WEB_ORIGIN=http://127.0.0.1:5173
export SIGAP_DATABASE_URL="postgres://sigap_test:sigap_test@127.0.0.1:$pg_port/sigap_test"
target="$root/backend/target"
cargo build --manifest-path "$root/backend/Cargo.toml" --offline --locked >/dev/null
"$target/debug/sigap-backend" migrate >/dev/null
today=$(TZ=Asia/Jakarta date +%F)
h_exam=$(python3 -c "import bcrypt; print(bcrypt.hashpw(b'ExamPass123!', bcrypt.gensalt(rounds=12)).decode())" 2>/dev/null || echo '\$2b\$04\$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2')
h_out=$(python3 -c "import bcrypt; print(bcrypt.hashpw(b'OutsiderPass123!', bcrypt.gensalt(rounds=12)).decode())" 2>/dev/null || echo "$h_exam")
docker exec -i "$cid" psql -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test <<SQL >/dev/null
INSERT INTO identity_roles(id,name) VALUES
 ('00000000-0000-4000-8000-000000000101','AKADEMIK'),
 ('00000000-0000-4000-8000-000000000102','OUTSIDER');
INSERT INTO identity_users(id,username,display_name,password_hash,role_id,enabled) VALUES
 ('00000000-0000-4000-8000-000000000001','petugas.ujian','Petugas Ujian','$h_exam','00000000-0000-4000-8000-000000000101',true),
 ('00000000-0000-4000-8000-000000000003','korektor.ujian','Korektor Ujian','$h_exam','00000000-0000-4000-8000-000000000101',true),
 ('00000000-0000-4000-8000-000000000002','outsider.user','Pengguna Luar','$h_out','00000000-0000-4000-8000-000000000102',true);
INSERT INTO access_user_overrides VALUES
 ('00000000-0000-4000-8000-000000000001','feafdd6c-8915-4f54-9e7a-699284f4d501',true),
 ('00000000-0000-4000-8000-000000000001','feafdd6c-8915-4f54-9e7a-699284f4d502',true),
 ('00000000-0000-4000-8000-000000000001','feafdd6c-8915-4f54-9e7a-699284f4d503',true),
 ('00000000-0000-4000-8000-000000000003','feafdd6c-8915-4f54-9e7a-699284f4d501',true),
 ('00000000-0000-4000-8000-000000000003','feafdd6c-8915-4f54-9e7a-699284f4d504',true);
INSERT INTO academic_dormitories(id,name,group_scope) VALUES
 ('00000000-0000-4000-8000-000000000301','Asrama Putra','PUTRA'),
 ('00000000-0000-4000-8000-000000000302','Asrama Putri','PUTRI');
INSERT INTO access_user_groups VALUES
 ('00000000-0000-4000-8000-000000000001','PUTRA'),
 ('00000000-0000-4000-8000-000000000003','PUTRA');
INSERT INTO access_user_dormitories VALUES
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000301'),
 ('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000301');
INSERT INTO academic_tracks(id,name) VALUES ('00000000-0000-4000-8000-000000000401','Fan Jurumiyah');
INSERT INTO academic_classes(id,name,dormitory_id,track_id) VALUES
 ('00000000-0000-4000-8000-000000000501','Kelas 1A','00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000401');
INSERT INTO academic_sks_versions(id,track_id,name,sks_key,passing_grade,valid_from,time_basis) VALUES
 ('00000000-0000-4000-8000-000000004001','00000000-0000-4000-8000-000000000401','SKS 1 — Bab Kalam','sks-1',75,'2026-01-01 00:00:00','ASIA_JAKARTA'),
 ('00000000-0000-4000-8000-000000004002','00000000-0000-4000-8000-000000000401','SKS 2 — Bab Irab','sks-2',70,'2026-01-01 00:00:00','ASIA_JAKARTA');
INSERT INTO academic_students(id,nis,name,group_scope,status,dormitory_id,class_id) VALUES
 ('00000000-0000-4000-8000-000000009001','2026001','Santri Putra','PUTRA','ACTIVE','00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000501'),
 ('00000000-0000-4000-8000-000000009002','2026002','Santri Putri','PUTRI','ACTIVE','00000000-0000-4000-8000-000000000302',NULL);
SQL
"$target/debug/sigap-backend" >"$work/out" 2>"$work/log" & pid=$!
live=0
for _ in $(seq 1 60); do if curl -fsS "http://127.0.0.1:$port/health/live" -o /dev/null 2>/dev/null; then live=1; break; fi; if ! kill -0 "$pid" 2>/dev/null; then cat "$work/log" >&2; exit 1; fi; sleep 1; done
[ "$live" = 1 ]
node "$root/openapi/verify-v5-runtime.mjs" "http://127.0.0.1:$port" "$today"

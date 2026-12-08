#!/usr/bin/env bash
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/.." && pwd -P)
work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-v3.XXXXXX")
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
today=$(docker exec "$cid" psql -X -q -A -t -U sigap_test -d sigap_test -c "SELECT to_char(clock_timestamp() AT TIME ZONE 'Asia/Jakarta','YYYY-MM-DD')")
dow=$(docker exec "$cid" psql -X -q -A -t -U sigap_test -d sigap_test -c "SELECT EXTRACT(DOW FROM (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date)::int")
docker exec -i "$cid" psql -U sigap_test -d sigap_test -v ON_ERROR_STOP=1 >/dev/null <<SQL
INSERT INTO identity_roles(id,name) VALUES ('00000000-0000-4000-8000-000000000101','KEAMANAN');
INSERT INTO identity_users(id,username,display_name,password_hash,enabled,role_id) VALUES
 ('00000000-0000-4000-8000-000000000001','guard_putra','Petugas Keamanan','\$2b\$04\$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2',true,'00000000-0000-4000-8000-000000000101'),
 ('00000000-0000-4000-8000-000000000002','teacher_putra','Pengajar Putra','\$2b\$04\$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2',true,'00000000-0000-4000-8000-000000000101'),
 ('00000000-0000-4000-8000-000000000003','outsider','Outsider','\$2b\$04\$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2',true,'00000000-0000-4000-8000-000000000101');
INSERT INTO access_user_overrides VALUES
 ('00000000-0000-4000-8000-000000000001','feafdd6c-8915-4f54-9e7a-699284f4d301',true),
 ('00000000-0000-4000-8000-000000000001','feafdd6c-8915-4f54-9e7a-699284f4d302',true),
 ('00000000-0000-4000-8000-000000000001','feafdd6c-8915-4f54-9e7a-699284f4d303',true),
 ('00000000-0000-4000-8000-000000000002','feafdd6c-8915-4f54-9e7a-699284f4d101',true);
INSERT INTO academic_dormitories(id,name,group_scope) VALUES
 ('00000000-0000-4000-8000-000000000301','Asrama Putra','PUTRA'),
 ('00000000-0000-4000-8000-000000000302','Asrama Putri','PUTRI');
INSERT INTO access_user_groups VALUES
 ('00000000-0000-4000-8000-000000000001','PUTRA'),
 ('00000000-0000-4000-8000-000000000002','PUTRA');
INSERT INTO access_user_dormitories VALUES
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000301'),
 ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000301');
INSERT INTO academic_tracks(id,name) VALUES ('00000000-0000-4000-8000-000000000401','Fan A');
INSERT INTO academic_classes(id,name,dormitory_id,track_id) VALUES
 ('00000000-0000-4000-8000-000000000501','Kelas 1A','00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000401');
INSERT INTO academic_subjects(id,name,track_id) VALUES ('00000000-0000-4000-8000-000000000601','Nahwu','00000000-0000-4000-8000-000000000401');
INSERT INTO academic_students(id,nis,name,group_scope,status,dormitory_id,class_id) VALUES
 ('00000000-0000-4000-8000-000000009001','2026001','Santri Putra','PUTRA','ACTIVE','00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000501'),
 ('00000000-0000-4000-8000-000000009002','2026002','Santri Putri','PUTRI','ACTIVE','00000000-0000-4000-8000-000000000302',NULL);
INSERT INTO academic_teachers(id,user_id,name,active) VALUES
 ('00000000-0000-4000-8000-000000001001','00000000-0000-4000-8000-000000000002','Ustadz Putra',true);
INSERT INTO academic_schedule_slots(id,dormitory_id,slot_number,start_time,end_time) VALUES
 ('00000000-0000-4000-8000-000000002001','00000000-0000-4000-8000-000000000301',1,'07:00','08:00');
INSERT INTO academic_schedule_versions(id,class_id,subject_id,teacher_id,slot_id,day_of_week,active,valid_from,time_basis) VALUES
 ('00000000-0000-4000-8000-000000003001','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000601','00000000-0000-4000-8000-000000001001','00000000-0000-4000-8000-000000002001',$dow,true,'2026-01-01 00:00:00','ASIA_JAKARTA');
INSERT INTO security_gate_passes(id,student_id,dormitory_id,group_scope,departed_at,expected_return_at,returned_at,destination,note,recorded_by_user_id,returned_by_user_id,revision,source,legacy_permit_id) VALUES
 ('00000000-0000-4000-8000-000000007951','00000000-0000-4000-8000-000000009001','00000000-0000-4000-8000-000000000301','PUTRA','2025-10-01 01:00:00+00',NULL,'2025-10-02 01:00:00+00','Izin keamanan legacy','Migrasi izin keamanan legacy','00000000-0000-4000-8000-000000000001',NULL,0,'LEGACY','leg-sec-1'),
 ('00000000-0000-4000-8000-000000007952','00000000-0000-4000-8000-000000009002','00000000-0000-4000-8000-000000000302','PUTRI','2025-10-01 01:00:00+00',NULL,'2025-10-02 01:00:00+00','Izin putri di luar scope','Migrasi izin keamanan legacy','00000000-0000-4000-8000-000000000001',NULL,0,'LEGACY','leg-sec-2');
SQL
"$target/debug/sigap-backend" >"$work/out" 2>"$work/log" & pid=$!
live=0
for _ in $(seq 1 60); do if curl -fsS "http://127.0.0.1:$port/health/live" -o /dev/null 2>/dev/null; then live=1; break; fi; if ! kill -0 "$pid" 2>/dev/null; then cat "$work/log" >&2; exit 1; fi; sleep 1; done
[ "$live" = 1 ]
node "$root/openapi/verify-v3-runtime.mjs" "http://127.0.0.1:$port" "$today"

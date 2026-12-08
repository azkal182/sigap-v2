#!/usr/bin/env bash
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/.." && pwd -P)
work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-v2.XXXXXX")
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
INSERT INTO identity_roles(id,name) VALUES ('00000000-0000-4000-8000-000000000101','Synthetic');
INSERT INTO identity_users(id,username,display_name,password_hash,enabled,role_id) VALUES
 ('00000000-0000-4000-8000-000000000001','primary_t','Primary Teacher','\$2b\$04\$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2',true,'00000000-0000-4000-8000-000000000101'),
 ('00000000-0000-4000-8000-000000000002','sub_t','Substitute Teacher','\$2b\$04\$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2',true,'00000000-0000-4000-8000-000000000101'),
 ('00000000-0000-4000-8000-000000000003','staff_override','Staff Override','\$2b\$04\$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2',true,'00000000-0000-4000-8000-000000000101'),
 ('00000000-0000-4000-8000-000000000004','outsider','Outsider','\$2b\$04\$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2',true,'00000000-0000-4000-8000-000000000101');
INSERT INTO access_user_overrides VALUES
 ('00000000-0000-4000-8000-000000000001','feafdd6c-8915-4f54-9e7a-699284f4d101',true),
 ('00000000-0000-4000-8000-000000000001','feafdd6c-8915-4f54-9e7a-699284f4d102',true),
 ('00000000-0000-4000-8000-000000000002','feafdd6c-8915-4f54-9e7a-699284f4d101',true),
 ('00000000-0000-4000-8000-000000000002','feafdd6c-8915-4f54-9e7a-699284f4d102',true),
 ('00000000-0000-4000-8000-000000000003','feafdd6c-8915-4f54-9e7a-699284f4d101',true),
 ('00000000-0000-4000-8000-000000000003','feafdd6c-8915-4f54-9e7a-699284f4d102',true),
 ('00000000-0000-4000-8000-000000000003','feafdd6c-8915-4f54-9e7a-699284f4d103',true),
 ('00000000-0000-4000-8000-000000000003','feafdd6c-8915-4f54-9e7a-699284f4d104',true);
INSERT INTO academic_dormitories(id,name,group_scope) VALUES ('00000000-0000-4000-8000-000000000301','Asrama Putra','PUTRA');
INSERT INTO access_user_groups VALUES
 ('00000000-0000-4000-8000-000000000001','PUTRA'),
 ('00000000-0000-4000-8000-000000000002','PUTRA'),
 ('00000000-0000-4000-8000-000000000003','PUTRA');
INSERT INTO access_user_dormitories VALUES
 ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000301'),
 ('00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000301'),
 ('00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000301');
INSERT INTO academic_tracks(id,name) VALUES ('00000000-0000-4000-8000-000000000401','Fan A');
INSERT INTO academic_classes(id,name,dormitory_id,track_id) VALUES ('00000000-0000-4000-8000-000000000501','Kelas 1A','00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000401');
INSERT INTO academic_subjects(id,name,track_id) VALUES ('00000000-0000-4000-8000-000000000601','Nahwu','00000000-0000-4000-8000-000000000401');
INSERT INTO academic_students(id,nis,name,group_scope,status,dormitory_id,class_id) VALUES
 ('00000000-0000-4000-8000-000000009001','2026001','Santri Satu','PUTRA','ACTIVE','00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000501');
INSERT INTO academic_teachers(id,user_id,name,active) VALUES
 ('00000000-0000-4000-8000-000000001001','00000000-0000-4000-8000-000000000001','Ustadz Utama',true),
 ('00000000-0000-4000-8000-000000001002','00000000-0000-4000-8000-000000000002','Ustadz Pengganti',true);
INSERT INTO academic_teacher_substitute_pairs(id,primary_teacher_id,substitute_teacher_id,valid_from) VALUES
 ('00000000-0000-4000-8000-000000001501','00000000-0000-4000-8000-000000001001','00000000-0000-4000-8000-000000001002',now()-interval '1 day');
INSERT INTO academic_schedule_slots(id,dormitory_id,slot_number,start_time,end_time) VALUES
 ('00000000-0000-4000-8000-000000002001','00000000-0000-4000-8000-000000000301',1,'07:00','08:00'),
 ('00000000-0000-4000-8000-000000002002','00000000-0000-4000-8000-000000000301',2,'08:00','09:00');
INSERT INTO academic_schedule_versions(id,class_id,subject_id,teacher_id,slot_id,day_of_week,active,valid_from,time_basis) VALUES
 ('00000000-0000-4000-8000-000000003001','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000601','00000000-0000-4000-8000-000000001001','00000000-0000-4000-8000-000000002001',$dow,true,'2026-01-01 00:00:00','ASIA_JAKARTA'),
 ('00000000-0000-4000-8000-000000003002','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000601','00000000-0000-4000-8000-000000001001','00000000-0000-4000-8000-000000002002',$dow,true,'2026-01-01 00:00:00','ASIA_JAKARTA');
INSERT INTO academic_legacy_teacher_attendance_records(id,legacy_id,teacher_id,schedule_id,source_date,source_date_key,status,source_status,source_created_at,source_updated_at) VALUES
 ('00000000-0000-4000-8000-000000007701','leg-ta-1','00000000-0000-4000-8000-000000001001','00000000-0000-4000-8000-000000003001','2025-11-10 00:00:00','2025-11-10','ABSENT','ABSENT','2025-11-10 00:00:00','2025-11-10 00:00:00');
SQL
"$target/debug/sigap-backend" >"$work/out" 2>"$work/log" & pid=$!
live=0
for _ in $(seq 1 60); do if curl -fsS "http://127.0.0.1:$port/health/live" -o /dev/null 2>/dev/null; then live=1; break; fi; if ! kill -0 "$pid" 2>/dev/null; then cat "$work/log" >&2; exit 1; fi; sleep 1; done
[ "$live" = 1 ]
node "$root/openapi/verify-v2-runtime.mjs" "http://127.0.0.1:$port" "$today"

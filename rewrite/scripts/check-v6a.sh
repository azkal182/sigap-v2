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
month=$(TZ=Asia/Jakarta date +%Y-%m)
h_rep=$(python3 -c "import bcrypt; print(bcrypt.hashpw(b'ReportPass123!', bcrypt.gensalt(rounds=12)).decode())" 2>/dev/null || echo '\$2b\$04\$KS4WGEs11ergk4JC72dYeO92Z3tE5R587nyTm8epSB1FI9aXWU.a2')
h_out=$(python3 -c "import bcrypt; print(bcrypt.hashpw(b'OutsiderPass123!', bcrypt.gensalt(rounds=12)).decode())" 2>/dev/null || echo "$h_rep")
docker exec -i "$cid" psql -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test <<SQL >/dev/null
INSERT INTO identity_roles(id,name) VALUES
 ('00000000-0000-4000-8000-000000000101','AKADEMIK'),
 ('00000000-0000-4000-8000-000000000102','PENGAJAR'),
 ('00000000-0000-4000-8000-000000000103','OUTSIDER');
INSERT INTO identity_users(id,username,display_name,password_hash,role_id,enabled) VALUES
 ('00000000-0000-4000-8000-000000000001','petugas.laporan','Petugas Laporan','$h_rep','00000000-0000-4000-8000-000000000101',true),
 ('00000000-0000-4000-8000-000000000002','wali.kelas','Wali Kelas Putra','$h_rep','00000000-0000-4000-8000-000000000102',true),
 ('00000000-0000-4000-8000-000000000003','outsider.user','Pengguna Luar','$h_out','00000000-0000-4000-8000-000000000103',true);
INSERT INTO access_user_overrides VALUES
 ('00000000-0000-4000-8000-000000000001','feafdd6c-8915-4f54-9e7a-699284f4d601',true),
 ('00000000-0000-4000-8000-000000000001','feafdd6c-8915-4f54-9e7a-699284f4d602',true);
INSERT INTO academic_dormitories(id,name,group_scope) VALUES
 ('00000000-0000-4000-8000-000000000301','Asrama Putra','PUTRA'),
 ('00000000-0000-4000-8000-000000000302','Asrama Putri','PUTRI');
INSERT INTO access_user_groups VALUES ('00000000-0000-4000-8000-000000000001','PUTRA');
INSERT INTO access_user_dormitories VALUES ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000301');
INSERT INTO academic_tracks(id,name,target_days) VALUES ('00000000-0000-4000-8000-000000000401','Fan Jurumiyah',180);
INSERT INTO academic_classes(id,name,dormitory_id,track_id,active) VALUES
 ('00000000-0000-4000-8000-000000000501','Kelas 1A','00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000401',true),
 ('00000000-0000-4000-8000-000000000502','Kelas 1B','00000000-0000-4000-8000-000000000302','00000000-0000-4000-8000-000000000401',true);
INSERT INTO academic_teachers(id,user_id,name,active) VALUES
 ('00000000-0000-4000-8000-000000001001','00000000-0000-4000-8000-000000000002','Ustadz Wali',true);
INSERT INTO academic_class_homeroom_assignments(id,class_id,teacher_id,valid_from) VALUES
 ('00000000-0000-4000-8000-000000001101','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000001001',now() - interval '30 days');
INSERT INTO academic_subjects(id,name,track_id) VALUES ('00000000-0000-4000-8000-000000000601','Nahwu','00000000-0000-4000-8000-000000000401');
INSERT INTO academic_schedule_slots(id,dormitory_id,slot_number,start_time,end_time) VALUES
 ('00000000-0000-4000-8000-000000002001','00000000-0000-4000-8000-000000000301',1,'07:00','08:00');
INSERT INTO academic_schedule_versions(id,class_id,subject_id,teacher_id,slot_id,day_of_week,active,valid_from,time_basis) VALUES
 ('00000000-0000-4000-8000-000000003001','00000000-0000-4000-8000-000000000501','00000000-0000-4000-8000-000000000601','00000000-0000-4000-8000-000000001001','00000000-0000-4000-8000-000000002001',1,true,'2026-01-01 00:00:00','ASIA_JAKARTA');
INSERT INTO academic_sks_versions(id,track_id,name,sks_key,passing_grade,valid_from,time_basis) VALUES
 ('00000000-0000-4000-8000-000000004001','00000000-0000-4000-8000-000000000401','SKS 1','sks-1',75,'2026-01-01 00:00:00','ASIA_JAKARTA'),
 ('00000000-0000-4000-8000-000000004002','00000000-0000-4000-8000-000000000401','SKS 2','sks-2',75,'2026-01-01 00:00:00','ASIA_JAKARTA');
INSERT INTO academic_students(id,nis,name,group_scope,status,dormitory_id,class_id) VALUES
 ('00000000-0000-4000-8000-000000009001','2026001','Santri Putra','PUTRA','ACTIVE','00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000501'),
 ('00000000-0000-4000-8000-000000009002','2026002','Santri Putri','PUTRI','ACTIVE','00000000-0000-4000-8000-000000000302','00000000-0000-4000-8000-000000000502');
INSERT INTO academic_student_class_history(id,student_id,class_id,start_at,status,time_basis) VALUES
 ('00000000-0000-4000-8000-000000009101','00000000-0000-4000-8000-000000009001','00000000-0000-4000-8000-000000000501',now() - interval '200 days','STUDYING','ASIA_JAKARTA');
INSERT INTO academic_attendance_sessions(id,schedule_id,root_schedule_id,class_id,slot_number,attendance_date,primary_teacher_id,actual_teacher_id,submitted_by_user_id,filled_by_mode) VALUES
 ('00000000-0000-4000-8000-000000007001','00000000-0000-4000-8000-000000003001','00000000-0000-4000-8000-000000003001','00000000-0000-4000-8000-000000000501',1,'${month}-01','00000000-0000-4000-8000-000000001001','00000000-0000-4000-8000-000000001001','00000000-0000-4000-8000-000000000002','PRIMARY'),
 ('00000000-0000-4000-8000-000000007002','00000000-0000-4000-8000-000000003001','00000000-0000-4000-8000-000000003001','00000000-0000-4000-8000-000000000501',1,'${month}-02','00000000-0000-4000-8000-000000001001','00000000-0000-4000-8000-000000001001','00000000-0000-4000-8000-000000000002','PRIMARY');
INSERT INTO academic_attendance_records(id,session_id,student_id,status,revision) VALUES
 ('00000000-0000-4000-8000-000000007101','00000000-0000-4000-8000-000000007001','00000000-0000-4000-8000-000000009001','PRESENT',0),
 ('00000000-0000-4000-8000-000000007102','00000000-0000-4000-8000-000000007002','00000000-0000-4000-8000-000000009001','SICK',0);
INSERT INTO academic_exam_registrations(id,student_id,dormitory_id,group_scope,sks_version_id,scheduled_at,scheduled_date,status,source) VALUES
 ('00000000-0000-4000-8000-000000008001','00000000-0000-4000-8000-000000009001','00000000-0000-4000-8000-000000000301','PUTRA','00000000-0000-4000-8000-000000004001',now(),'${month}-01','COMPLETED','OPERATIONAL');
INSERT INTO academic_exam_results(id,registration_id,score,passing_grade_snapshot,passed,attempt_number) VALUES
 ('00000000-0000-4000-8000-000000008101','00000000-0000-4000-8000-000000008001',90,75,true,1);
SQL
"$target/debug/sigap-backend" >"$work/out" 2>"$work/log" & pid=$!
live=0
for _ in $(seq 1 60); do if curl -fsS "http://127.0.0.1:$port/health/live" -o /dev/null 2>/dev/null; then live=1; break; fi; if ! kill -0 "$pid" 2>/dev/null; then cat "$work/log" >&2; exit 1; fi; sleep 1; done
[ "$live" = 1 ]
node "$root/openapi/verify-v6a-runtime.mjs" "http://127.0.0.1:$port" "$month"

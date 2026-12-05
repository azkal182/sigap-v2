#!/usr/bin/env bash
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/.." && pwd -P)
work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-v0.XXXXXX")
cid=''; pid=''; provider_pid=''
cleanup() {
  if [ -n "$provider_pid" ]; then kill "$provider_pid" >/dev/null 2>&1 || true; wait "$provider_pid" 2>/dev/null || true; fi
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
INSERT INTO access_permissions(id,resource,action) VALUES ('00000000-0000-4000-8000-000000000201','student','view'),('00000000-0000-4000-8000-000000000202','student','add'),('00000000-0000-4000-8000-000000000203','student','edit');
INSERT INTO access_user_overrides SELECT u.id,p.id,true FROM identity_users u CROSS JOIN access_permissions p WHERE username IN ('allowed','partial') AND p.resource='student';
INSERT INTO academic_dormitories(id,name,group_scope) VALUES('00000000-0000-4000-8000-000000000303','Synthetic C','PUTRA');
INSERT INTO access_user_dormitories SELECT id,'00000000-0000-4000-8000-000000000303' FROM identity_users WHERE username='allowed';
INSERT INTO academic_tracks(id,name) VALUES ('00000000-0000-4000-8000-000000000401','Synthetic fan');
INSERT INTO academic_classes(id,name,dormitory_id,track_id,active) VALUES ('00000000-0000-4000-8000-000000000501','Synthetic class','00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000401',true);
INSERT INTO academic_students(id,nis,name,group_scope,status,dormitory_id) VALUES ('00000000-0000-4000-8000-000000000601','test-1','Synthetic Alpha','PUTRA','GRADUATED',NULL),('00000000-0000-4000-8000-000000000602','test-2','Synthetic Beta','PUTRA','INACTIVE',NULL),('00000000-0000-4000-8000-000000000603','test-3','Synthetic Gamma','PUTRA','INACTIVE',NULL),('00000000-0000-4000-8000-000000000604','test-4','Synthetic Delta','PUTRA','ACTIVE',NULL),('00000000-0000-4000-8000-000000000605','test-5','Synthetic Excluded','PUTRA','ACTIVE',NULL);
INSERT INTO academic_migration_excluded_students VALUES ('00000000-0000-4000-8000-000000000605','NO_DORMITORY_OR_HISTORY');
INSERT INTO academic_student_dormitory_history(id,student_id,dormitory_id,start_at,status,dormitory_name_snapshot,time_basis) VALUES
('00000000-0000-4000-8000-000000000701','00000000-0000-4000-8000-000000000601','00000000-0000-4000-8000-000000000301','2020-01-01','GRADUATED','Synthetic A','LEGACY_UNKNOWN'),
('00000000-0000-4000-8000-000000000702','00000000-0000-4000-8000-000000000602','00000000-0000-4000-8000-000000000301','2020-01-01','TRANSFERRED','Synthetic A','LEGACY_UNKNOWN'),
('00000000-0000-4000-8000-000000000703','00000000-0000-4000-8000-000000000602','00000000-0000-4000-8000-000000000303','2021-01-01','TRANSFERRED','Synthetic C','LEGACY_UNKNOWN'),
('00000000-0000-4000-8000-000000000704','00000000-0000-4000-8000-000000000603','00000000-0000-4000-8000-000000000301','2021-01-01','TRANSFERRED','Synthetic A','LEGACY_UNKNOWN'),
('00000000-0000-4000-8000-000000000705','00000000-0000-4000-8000-000000000603','00000000-0000-4000-8000-000000000303','2021-01-01','TRANSFERRED','Synthetic C','LEGACY_UNKNOWN');
INSERT INTO academic_student_class_history(id,student_id,class_id,start_at,status,class_name_snapshot,dormitory_name_snapshot,time_basis) VALUES ('00000000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000601','00000000-0000-4000-8000-000000000501','2020-02-01','GRADUATED','Synthetic class','Synthetic A','LEGACY_UNKNOWN');
SQL
docker exec -i "$cid" psql -U sigap_test -d sigap_test -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
INSERT INTO access_permissions(id,resource,action) VALUES('00000000-0000-4000-8000-000000000204','dormitory','view'),('00000000-0000-4000-8000-000000000205','dormitory','edit');
INSERT INTO access_user_overrides SELECT u.id,p.id,true FROM identity_users u CROSS JOIN access_permissions p WHERE u.username IN ('allowed','partial') AND p.resource='dormitory';
UPDATE identity_users SET all_dormitories=true WHERE username='allowed';
INSERT INTO academic_tracks(id,name) VALUES ('00000000-0000-4000-8000-000000000402','Synthetic next fan');
UPDATE academic_classes SET active=true,teacher_name='Synthetic Teacher' WHERE id='00000000-0000-4000-8000-000000000501';
INSERT INTO academic_classes(id,name,dormitory_id,track_id,active) VALUES('00000000-0000-4000-8000-000000000502','Synthetic Target','00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000401',true),('00000000-0000-4000-8000-000000000503','Synthetic Other Dorm','00000000-0000-4000-8000-000000000303','00000000-0000-4000-8000-000000000401',true),('00000000-0000-4000-8000-000000000504','Synthetic Next Fan','00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000402',true);
INSERT INTO academic_dormitory_tracks(dormitory_id,track_id,level) VALUES('00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000401',1);
INSERT INTO academic_subjects(id,legacy_id,track_id,name) VALUES('00000000-0000-4000-8000-000000000410','synthetic-subject','00000000-0000-4000-8000-000000000401','Synthetic subject');
INSERT INTO academic_sks_versions(id,legacy_id,track_id,name,valid_from,valid_to,time_basis) VALUES('00000000-0000-4000-8000-000000000420','synthetic-sks','00000000-0000-4000-8000-000000000401','Synthetic SKS','2020-02-01','2020-01-01','LEGACY_UNKNOWN');
INSERT INTO academic_students(id,nis,name,group_scope,status,dormitory_id,class_id) VALUES
 ('00000000-0000-4000-8000-000000000610','transfer-1','Synthetic One','PUTRA','ACTIVE','00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000501'),
 ('00000000-0000-4000-8000-000000000611','transfer-2','Synthetic Two','PUTRA','ACTIVE','00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000501'),
 ('00000000-0000-4000-8000-000000000612','transfer-3','Synthetic Three','PUTRA','ACTIVE','00000000-0000-4000-8000-000000000301','00000000-0000-4000-8000-000000000501'),
 ('00000000-0000-4000-8000-000000000613','transfer-4','Synthetic Four','PUTRA','ACTIVE','00000000-0000-4000-8000-000000000301',NULL);
INSERT INTO academic_student_class_history(id,student_id,class_id,start_at,status,class_name_snapshot,dormitory_name_snapshot,time_basis) SELECT gen_random_uuid(),id,class_id,'2020-01-01','STUDYING','Synthetic class','Synthetic A','ASIA_JAKARTA' FROM academic_students WHERE nis IN ('transfer-1','transfer-2');
INSERT INTO academic_student_dormitory_history(id,student_id,dormitory_id,start_at,status,dormitory_name_snapshot,time_basis) SELECT gen_random_uuid(),id,dormitory_id,'2020-01-01','ACTIVE','Synthetic A','ASIA_JAKARTA' FROM academic_students WHERE nis IN ('transfer-1','transfer-2','transfer-3','transfer-4');
SQL
"$target/debug/sigap-backend" >"$work/out" 2>"$work/log" & pid=$!
live=0
for _ in $(seq 1 60); do if curl -fsS "http://127.0.0.1:$port/health/live" -o /dev/null 2>/dev/null; then live=1; break; fi; if ! kill -0 "$pid" 2>/dev/null; then cat "$work/log" >&2; exit 1; fi; sleep 1; done
[ "$live" = 1 ]
verifier=${SIGAP_RUNTIME_VERIFIER:-verify-v0c-runtime.mjs}
case "$verifier" in verify-v0c-runtime.mjs|verify-v0d-runtime.mjs|verify-v1-history-runtime.mjs|verify-v1-submit-runtime.mjs|verify-v1-shadow-runtime.mjs) ;; *) printf 'Unknown runtime verifier.\n' >&2; exit 1 ;; esac
node "$root/openapi/$verifier" "http://127.0.0.1:$port" "$cid"

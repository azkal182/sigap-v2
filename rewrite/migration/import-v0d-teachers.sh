#!/usr/bin/env bash
# Import only legacy teachers and their teaching-dormitory relationships.
# Never run the initial importer against an existing preview.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd -P)
[ "$#" = 2 ] || { printf 'Usage: --test|--local backup.sql\n' >&2; exit 2; }
mode=$1
case "$mode" in --test|--local) ;; *) exit 2 ;; esac
source_path=$(realpath -e -- "$2")
case "$source_path" in "$root"/docs/data/*.sql) ;; *) printf 'Invalid source location.\n' >&2; exit 2 ;; esac
work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-v0d.XXXXXX")
source_cid=''; test_cid=''; target_cid=''; staging_created=0
cleanup() {
 if [ "$staging_created" = 1 ] && [ -n "$target_cid" ]; then
  docker exec "$target_cid" psql -X -q -U "$target_user" -d "$target_db" -c 'DROP SCHEMA IF EXISTS legacy_v0d CASCADE' >"$work/cleanup.out" 2>"$work/cleanup.err" || printf 'Staging cleanup failed; inspect target.\n' >&2
 fi
 if [ -n "$source_cid" ]; then docker rm -f "$source_cid" >/dev/null 2>&1 || true; fi
 if [ -n "$test_cid" ]; then docker rm -f "$test_cid" >/dev/null 2>&1 || true; fi
 rm -rf -- "$work"
}
trap cleanup EXIT
preview_cid=$(docker compose -f "$root/rewrite/compose.yaml" --project-directory "$root/rewrite" ps -q db-rewrite)
[ -n "$preview_cid" ] || { printf 'Preview database not running.\n' >&2; exit 1; }
project=$(docker inspect -f '{{ index .Config.Labels "com.docker.compose.project" }}' "$preview_cid")
service=$(docker inspect -f '{{ index .Config.Labels "com.docker.compose.service" }}' "$preview_cid")
port=$(docker port "$preview_cid" 5432/tcp)
[ "$project" = sigap-rewrite-local ] && [ "$service" = db-rewrite ] && [ "$port" = 127.0.0.1:55432 ] || { printf 'Unexpected preview target.\n' >&2; exit 1; }
if [ "$mode" = --test ]; then
 docker exec "$preview_cid" pg_dump -U sigap_rewrite_dev -d sigap_rewrite_dev -Fc --no-owner --no-privileges > "$work/preview.dump"
 test_cid=$(docker run -d --rm --network none --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=512m -e POSTGRES_USER=sigap_test -e POSTGRES_DB=sigap_test -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16)
 for _ in $(seq 1 60); do docker exec "$test_cid" pg_isready -h 127.0.0.1 -U sigap_test -d sigap_test >/dev/null 2>&1 && break; sleep 1; done
 docker exec -i "$test_cid" pg_restore -U sigap_test -d sigap_test --no-owner --no-privileges < "$work/preview.dump" >"$work/restore.out" 2>"$work/restore.err" || { printf 'Preview clone restore failed.\n' >&2; exit 1; }
 target_cid=$test_cid; target_user=sigap_test; target_db=sigap_test
 before_schedule_digest=$(docker exec "$target_cid" psql -X -q -A -t -U "$target_user" -d "$target_db" -c "SELECT md5(COALESCE(string_agg(id::text || '|' || COALESCE(legacy_id,'') || '|' || valid_from::text || '|' || COALESCE(valid_to::text,'') || '|' || active::text, ',' ORDER BY id),'')) FROM academic_schedule_versions")
 for migration in "$root"/rewrite/backend/migrations/20261204*_v0d_*.sql; do
  version=$(basename "$migration"); version=${version%%_*}
  applied=$(docker exec "$target_cid" psql -X -q -A -t -U "$target_user" -d "$target_db" -c "SELECT count(*) FROM _sqlx_migrations WHERE version=$version AND success")
  if [ "$applied" = 0 ]; then
   docker exec -i "$target_cid" psql -X -q -1 -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" < "$migration" >"$work/schema.out" 2>"$work/schema.err" || { printf 'Schema rehearsal failed.\n' >&2; exit 1; }
  fi
 done
 after_schedule_digest=$(docker exec "$target_cid" psql -X -q -A -t -U "$target_user" -d "$target_db" -c "SELECT md5(COALESCE(string_agg(id::text || '|' || COALESCE(legacy_id,'') || '|' || valid_from::text || '|' || COALESCE(valid_to::text,'') || '|' || active::text, ',' ORDER BY id),'')) FROM academic_schedule_versions")
 [ "$before_schedule_digest" = "$after_schedule_digest" ] || { printf 'Schema migration changed schedule IDs, source times or active status.\n' >&2; exit 1; }
else
 target_cid=$preview_cid; target_user=sigap_rewrite_dev; target_db=sigap_rewrite_dev
 backup_dir="$root/rewrite/.local-backups"
 mkdir -p -m 700 "$backup_dir"
 chmod 700 "$backup_dir"
 backup_path=$(mktemp "$backup_dir/v0d-before.XXXXXXXX.dump")
 docker exec "$target_cid" pg_dump -U "$target_user" -d "$target_db" -Fc --no-owner --no-privileges > "$backup_path" || { rm -f "$backup_path"; printf 'Preview backup failed.\n' >&2; exit 1; }
 test_cid=$(docker run -d --rm --network none --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=512m -e POSTGRES_USER=sigap_test -e POSTGRES_DB=sigap_test -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16)
 for _ in $(seq 1 60); do docker exec "$test_cid" pg_isready -h 127.0.0.1 -U sigap_test -d sigap_test >/dev/null 2>&1 && break; sleep 1; done
 docker exec -i "$test_cid" pg_restore -U sigap_test -d sigap_test --no-owner --no-privileges < "$backup_path" >"$work/restore.out" 2>"$work/restore.err" || { printf 'Preview backup restore verification failed.\n' >&2; exit 1; }
 [ -f "$root/rewrite/.env" ] || { printf 'Local configuration missing.\n' >&2; exit 1; }
 set -a
 . "$root/rewrite/.env"
 set +a
 [ -n "${SIGAP_MEMBER_API_BASE_URL:-}" ] || unset SIGAP_MEMBER_API_BASE_URL
 [ -n "${SIGAP_MEMBER_API_KEY:-}" ] || unset SIGAP_MEMBER_API_KEY
 [ -n "${SIGAP_METRICS_TOKEN:-}" ] || unset SIGAP_METRICS_TOKEN
 : "${SIGAP_REWRITE_DB_PASSWORD:?Missing local database password}"
 export SIGAP_ENV=local SIGAP_BIND_ADDRESS=127.0.0.1:3001 SIGAP_WEB_ORIGIN=http://127.0.0.1:5173
 export SIGAP_DATABASE_URL="postgres://sigap_rewrite_dev:${SIGAP_REWRITE_DB_PASSWORD}@127.0.0.1:55432/sigap_rewrite_dev"
 (cd "$root/rewrite/backend" && cargo run --offline --locked -- migrate) >"$work/migrate.out" 2>"$work/migrate.err" || { printf 'Preview schema migration failed; verified backup retained.\n' >&2; exit 1; }
fi
exists=$(docker exec "$target_cid" psql -X -q -A -t -U "$target_user" -d "$target_db" -c "SELECT count(*) FROM pg_namespace WHERE nspname='legacy_v0d'")
[ "$exists" = 0 ] || { printf 'Target staging exists; import refused.\n' >&2; exit 1; }
source_cid=$(docker run -d --rm --network none --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=2g -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16)
for _ in $(seq 1 60); do docker exec "$source_cid" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1 && break; sleep 1; done
docker exec "$source_cid" createdb -U postgres legacy
docker exec -i "$source_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy < "$source_path" >"$work/source.out" 2>"$work/source.err" || { printf 'Backup restore failed.\n' >&2; exit 1; }
# The present snapshot contains no source pairs, linked homerooms or pivot rows.
# They need explicit provenance-preserving mapping before another source can be
# accepted; never silently drop records that appear in a newer backup.
unsupported=$(docker exec "$source_cid" psql -X -q -A -t -F '|' -U postgres -d legacy -c 'SELECT (SELECT count(*) FROM "Teacher" WHERE "substituteTeacherId" IS NOT NULL),(SELECT count(*) FROM "Class" WHERE "teacherId" IS NOT NULL),(SELECT count(*) FROM "TeacherSubjectClass")')
[ "$unsupported" = '0|0|0' ] || { printf 'Source contains teacher pairs, linked homerooms or teacher-subject-class data requiring reconciliation; import refused.\n' >&2; exit 1; }
docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" >"$work/stage.out" 2>"$work/stage.err" <<'SQL'
BEGIN;
CREATE SCHEMA legacy_v0d;
CREATE TABLE legacy_v0d.teachers(id text PRIMARY KEY,user_id text NOT NULL,name text NOT NULL,active boolean NOT NULL,deleted_at timestamp,salary_grade text);
CREATE TABLE legacy_v0d.teacher_dormitories(teacher_id text NOT NULL,dormitory_id text NOT NULL,PRIMARY KEY(teacher_id,dormitory_id));
CREATE TABLE legacy_v0d.slots(id text PRIMARY KEY,dormitory_id text NOT NULL,slot_number integer NOT NULL,start_time text NOT NULL,end_time text NOT NULL);
CREATE TABLE legacy_v0d.schedules(id text PRIMARY KEY,class_id text NOT NULL,subject_id text NOT NULL,teacher_id text NOT NULL,slot_id text NOT NULL,day_of_week smallint NOT NULL,active boolean NOT NULL,valid_from timestamp NOT NULL,valid_to timestamp);
COMMIT;
SQL
staging_created=1
docker exec "$source_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c 'COPY (SELECT id,"userId",name,active,"deletedAt","salaryGrade"::text FROM public."Teacher") TO STDOUT' 2>"$work/export.err" | docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c 'COPY legacy_v0d.teachers(id,user_id,name,active,deleted_at,salary_grade) FROM STDIN' >"$work/copy.out" 2>"$work/copy.err" || { printf 'Teacher staging failed.\n' >&2; exit 1; }
docker exec "$source_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c 'COPY (SELECT "teacherId","dormitoryId" FROM public."TeacherDormitory") TO STDOUT' 2>"$work/export.err" | docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c 'COPY legacy_v0d.teacher_dormitories(teacher_id,dormitory_id) FROM STDIN' >"$work/copy.out" 2>"$work/copy.err" || { printf 'Teacher assignments staging failed.\n' >&2; exit 1; }
docker exec "$source_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c 'COPY (SELECT id,"dormitoryId",slot,"startTime","endTime" FROM public."ScheduleSlot") TO STDOUT' 2>"$work/export.err" | docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c 'COPY legacy_v0d.slots(id,dormitory_id,slot_number,start_time,end_time) FROM STDIN' >"$work/copy.out" 2>"$work/copy.err" || { printf 'Slots staging failed.\n' >&2; exit 1; }
docker exec "$source_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c 'COPY (SELECT id,"classId","subjectId","teacherId","scheduleSlotId","dayOfWeek",active,"validFrom","validTo" FROM public."Schedule") TO STDOUT' 2>"$work/export.err" | docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c 'COPY legacy_v0d.schedules(id,class_id,subject_id,teacher_id,slot_id,day_of_week,active,valid_from,valid_to) FROM STDIN' >"$work/copy.out" 2>"$work/copy.err" || { printf 'Schedules staging failed.\n' >&2; exit 1; }
run_import() { docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" < "$root/rewrite/migration/v0d-teachers-import.sql" >"$work/import.out" 2>"$work/import.err"; }
run_schedules() { docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" < "$root/rewrite/migration/v0d-schedules-import.sql" >"$work/schedules.out" 2>"$work/schedules.err"; }
# Both domains commit together; independent advisory locks are held until commit.
sed '/^BEGIN;$/d; /^COMMIT;$/d' "$root/rewrite/migration/v0d-teachers-import.sql" > "$work/combined.sql"
sed '/^BEGIN;$/d; /^COMMIT;$/d' "$root/rewrite/migration/v0d-schedules-import.sql" >> "$work/combined.sql"
run_combined() { docker exec -i "$target_cid" psql -X -q -1 -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" < "$work/combined.sql" >"$work/import.out" 2>"$work/import.err"; }
run_combined || { printf 'V0d import rejected or failed; transaction rolled back.\n' >&2; exit 1; }
if [ "$mode" = --test ]; then
 docker exec "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c 'CREATE TABLE v0d_test_uuid AS SELECT id,legacy_id FROM academic_teachers; CREATE TABLE v0d_test_schedule_uuid AS SELECT id,legacy_id FROM academic_schedule_versions; CREATE TABLE v0d_test_slot_uuid AS SELECT id,legacy_id FROM academic_schedule_slots; UPDATE academic_teachers SET name=name || chr(32) WHERE id=(SELECT min(id::text)::uuid FROM academic_teachers); CREATE TABLE v0d_test_edit AS SELECT id,name FROM academic_teachers' >"$work/test.out" 2>"$work/test.err"
 run_import || { printf 'Teacher replay failed.\n' >&2; exit 1; }
 run_schedules || { printf 'Schedule replay failed.\n' >&2; exit 1; }
 docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" >"$work/test.out" 2>"$work/test.err" <<'SQL'
CREATE TABLE v0d_test_new_assignment AS SELECT t.id AS teacher_id,d.legacy_id AS dormitory_id FROM legacy_v0d.teachers t CROSS JOIN academic_dormitories d WHERE d.legacy_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM legacy_v0d.teacher_dormitories x WHERE x.teacher_id=t.id AND x.dormitory_id=d.legacy_id) LIMIT 1;
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM v0d_test_new_assignment) THEN RAISE EXCEPTION 'No rollback fixture candidate'; END IF; END $$;
INSERT INTO legacy_v0d.teacher_dormitories SELECT * FROM v0d_test_new_assignment;
UPDATE legacy_v0d.schedules SET active=NOT active WHERE id=(SELECT min(id) FROM legacy_v0d.schedules);
SQL
 if run_combined; then printf 'Combined import failed to reject drift.\n' >&2; exit 1; fi
 docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" >"$work/test.out" 2>"$work/test.err" <<'SQL'
DO $$ BEGIN IF EXISTS(SELECT 1 FROM v0d_test_new_assignment n JOIN academic_teachers t ON t.legacy_id=n.teacher_id JOIN academic_dormitories d ON d.legacy_id=n.dormitory_id JOIN academic_teacher_dormitories x ON x.teacher_id=t.id AND x.dormitory_id=d.id) THEN RAISE EXCEPTION 'Combined rollback failed'; END IF; END $$;
DELETE FROM legacy_v0d.teacher_dormitories x USING v0d_test_new_assignment n WHERE x.teacher_id=n.teacher_id AND x.dormitory_id=n.dormitory_id;
UPDATE legacy_v0d.schedules SET active=NOT active WHERE id=(SELECT min(id) FROM legacy_v0d.schedules);
SQL
 docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" >"$work/test.out" 2>"$work/test.err" <<'SQL'
DO $$ BEGIN
 IF EXISTS((SELECT id,legacy_id FROM v0d_test_uuid) EXCEPT (SELECT id,legacy_id FROM academic_teachers)) OR EXISTS((SELECT id,name FROM v0d_test_edit) EXCEPT (SELECT id,name FROM academic_teachers)) OR EXISTS((SELECT id,legacy_id FROM v0d_test_schedule_uuid) EXCEPT (SELECT id,legacy_id FROM academic_schedule_versions)) OR EXISTS((SELECT id,legacy_id FROM v0d_test_slot_uuid) EXCEPT (SELECT id,legacy_id FROM academic_schedule_slots)) THEN RAISE EXCEPTION 'UUID or edit changed'; END IF;
END $$;
UPDATE legacy_v0d.teachers SET name=name || chr(32) WHERE id=(SELECT min(id) FROM legacy_v0d.teachers);
UPDATE legacy_v0d.schedules SET active=NOT active WHERE id=(SELECT min(id) FROM legacy_v0d.schedules);
SQL
 if run_import; then printf 'Teacher source drift was not rejected.\n' >&2; exit 1; fi
 if run_schedules; then printf 'Schedule source drift was not rejected.\n' >&2; exit 1; fi
fi
result=$(docker exec "$target_cid" psql -X -q -A -t -F '|' -U "$target_user" -d "$target_db" -c "SELECT (SELECT count(*) FROM academic_teachers WHERE legacy_id IS NOT NULL),(SELECT count(*) FROM academic_teacher_dormitories),(SELECT count(*) FROM academic_schedule_slots WHERE legacy_id IS NOT NULL),(SELECT count(*) FROM academic_schedule_versions WHERE legacy_id IS NOT NULL),(SELECT count(*) FROM academic_schedule_versions WHERE valid_to < valid_from)")
printf 'V0d rehearsal %s: teachers|assignments|slots|schedules|inverted = %s\n' "$mode" "$result"

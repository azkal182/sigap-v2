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
work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-v1.XXXXXX")
source_cid=''; test_cid=''; target_cid=''; staging_created=0
cleanup() {
 if [ "$staging_created" = 1 ] && [ -n "$target_cid" ]; then
  docker exec "$target_cid" psql -X -q -U "$target_user" -d "$target_db" -c 'DROP SCHEMA IF EXISTS legacy_v1 CASCADE' >"$work/cleanup.out" 2>"$work/cleanup.err" || printf 'Staging cleanup failed; inspect target.\n' >&2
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

 for migration in "$root"/rewrite/backend/migrations/20261205*_v1_*.sql; do
  version=$(basename "$migration"); version=${version%%_*}
  applied=$(docker exec "$target_cid" psql -X -q -A -t -U "$target_user" -d "$target_db" -c "SELECT count(*) FROM _sqlx_migrations WHERE version=$version AND success")
  if [ "$applied" = 0 ]; then
   docker exec -i "$target_cid" psql -X -q -1 -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" < "$migration" >"$work/schema.out" 2>"$work/schema.err" || { printf 'Schema rehearsal failed.\n' >&2; exit 1; }
  fi
 done

else
 target_cid=$preview_cid; target_user=sigap_rewrite_dev; target_db=sigap_rewrite_dev
 backup_dir="$root/rewrite/.local-backups"
 mkdir -p -m 700 "$backup_dir"
 chmod 700 "$backup_dir"
 backup_path=$(mktemp "$backup_dir/v1-before.XXXXXXXX.dump")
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

exists=$(docker exec "$target_cid" psql -X -q -A -t -U "$target_user" -d "$target_db" -c "SELECT count(*) FROM pg_namespace WHERE nspname='legacy_v1'")
[ "$exists" = 0 ] || { printf 'Target staging exists; import refused.\n' >&2; exit 1; }
source_cid=$(docker run -d --rm --network none --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=2g -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16)
for _ in $(seq 1 60); do docker exec "$source_cid" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1 && break; sleep 1; done
docker exec "$source_cid" createdb -U postgres legacy
docker exec -i "$source_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy < "$source_path" >"$work/source.out" 2>"$work/source.err" || { printf 'Backup restore failed.\n' >&2; exit 1; }
source_shadow_events=$(docker exec "$source_cid" psql -X -q -A -t -v ON_ERROR_STOP=1 -U postgres -d legacy -c 'SELECT count(*) FROM public.shadow_events')
printf 'Legacy snapshot shadow events = %s (coverage unknown)\n' "$source_shadow_events"
docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" >"$work/stage.out" 2>"$work/stage.err" <<'SQL'
BEGIN;
CREATE SCHEMA legacy_v1;
CREATE TABLE legacy_v1."Absence"(id text PRIMARY KEY,"studentId" text NOT NULL,"scheduleId" text NOT NULL,"filledByTeacherId" text,date timestamp NOT NULL,"absentDate" text NOT NULL,status text NOT NULL,"autoFromPermit" boolean NOT NULL,note text,"createdAt" timestamp NOT NULL,"updatedAt" timestamp NOT NULL);
CREATE TABLE legacy_v1."Permit"(id text PRIMARY KEY,"studentId" text NOT NULL,"createdByUserId" text NOT NULL,"startDate" timestamp NOT NULL,"endDate" timestamp,"allowedSlots" integer[] NOT NULL,"permitSTatus" text NOT NULL,reason text NOT NULL,"createdAt" timestamp NOT NULL,"updatedAt" timestamp NOT NULL);
CREATE TABLE legacy_v1."TeacherAbsence"(id text PRIMARY KEY,"teacherId" text NOT NULL,"scheduleId" text NOT NULL,date timestamp NOT NULL,"dateKey" text NOT NULL,status text NOT NULL,note text,"createdAt" timestamp NOT NULL,"updatedAt" timestamp NOT NULL);
COMMIT;
SQL
staging_created=1
docker exec "$source_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c 'COPY (SELECT a.id,a."studentId",a."scheduleId",a."filledByTeacherId",a.date,a."absentDate",a.status::text,a."autoFromPermit",a.note,a."createdAt",a."updatedAt" FROM public."Absence" a JOIN public."Student" s ON s.id=a."studentId" WHERE s."dormitoryId" IS NOT NULL OR EXISTS (SELECT 1 FROM public."DormitoryHistory" dh WHERE dh."studentId"=s.id)) TO STDOUT' 2>"$work/export.err" | docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c 'COPY legacy_v1."Absence"(id,"studentId","scheduleId","filledByTeacherId",date,"absentDate",status,"autoFromPermit",note,"createdAt","updatedAt") FROM STDIN' >"$work/copy.out" 2>"$work/copy.err" || { printf 'Attendance staging failed.\n' >&2; exit 1; }
docker exec "$source_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c 'COPY (SELECT id,"teacherId","scheduleId",date,"dateKey",status::text,note,"createdAt","updatedAt" FROM public."TeacherAbsence") TO STDOUT' 2>"$work/export.err" | docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c 'COPY legacy_v1."TeacherAbsence"(id,"teacherId","scheduleId",date,"dateKey",status,note,"createdAt","updatedAt") FROM STDIN' >"$work/copy.out" 2>"$work/copy.err" || { printf 'Teacher attendance staging failed.\n' >&2; exit 1; }
docker exec "$source_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c 'COPY (SELECT p.id,p."studentId",p."createdByUserId",p."startDate",p."endDate",p."allowedSlots",p."permitSTatus"::text,p.reason,p."createdAt",p."updatedAt" FROM public."Permit" p JOIN public."Student" s ON s.id=p."studentId" WHERE s."dormitoryId" IS NOT NULL OR EXISTS(SELECT 1 FROM public."DormitoryHistory" dh WHERE dh."studentId"=s.id)) TO STDOUT' 2>"$work/export.err" | docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c 'COPY legacy_v1."Permit"(id,"studentId","createdByUserId","startDate","endDate","allowedSlots","permitSTatus",reason,"createdAt","updatedAt") FROM STDIN' >"$work/copy.out" 2>"$work/copy.err" || { printf 'Permit staging failed.\n' >&2; exit 1; }
sed '/^BEGIN;$/d; /^COMMIT;$/d' "$root/rewrite/migration/v1-permits-import.sql" > "$work/combined.sql"
sed '/^BEGIN;$/d; /^COMMIT;$/d' "$root/rewrite/migration/v1-attendance-history-import.sql" >> "$work/combined.sql"
run_combined() { docker exec -i "$target_cid" psql -X -q -1 -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" < "$work/combined.sql" >"$work/combined.out" 2>"$work/combined.err"; }
run_combined || { printf 'V1 history and permit import rejected; combined transaction rolled back.\n' >&2; exit 1; }
if [ "$mode" = --test ]; then
 docker exec "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c 'CREATE TABLE v1_test_uuid AS SELECT id,legacy_id FROM academic_legacy_attendance_records; CREATE TABLE v1_test_teacher_uuid AS SELECT id,legacy_id FROM academic_legacy_teacher_attendance_records; CREATE TABLE v1_test_permit_uuid AS SELECT id,legacy_id FROM academic_legacy_permits' >"$work/test.out" 2>"$work/test.err"
 run_combined || { printf 'Combined replay failed.\n' >&2; exit 1; }
 comparison=$(docker exec "$target_cid" psql -X -q -A -t -F '|' -U "$target_user" -d "$target_db" -c "SELECT count(*) FILTER (WHERE ROW(a.status,a.note,a.auto_from_permit) IS NOT DISTINCT FROM ROW(src.status,src.note,src.\"autoFromPermit\")),count(*) FILTER (WHERE ROW(a.status,a.note,a.auto_from_permit) IS DISTINCT FROM ROW(src.status,src.note,src.\"autoFromPermit\")) FROM legacy_v1.\"Absence\" src JOIN academic_legacy_attendance_records a ON a.legacy_id=src.id")
 printf 'V1 snapshot attendance comparison match|different = %s (not event shadow)\n' "$comparison"
 docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" >"$work/test.out" 2>"$work/test.err" <<'SQL'
DO $$ BEGIN IF EXISTS((SELECT id,legacy_id FROM v1_test_uuid) EXCEPT (SELECT id,legacy_id FROM academic_legacy_attendance_records)) OR EXISTS((SELECT id,legacy_id FROM v1_test_teacher_uuid) EXCEPT (SELECT id,legacy_id FROM academic_legacy_teacher_attendance_records)) OR EXISTS((SELECT id,legacy_id FROM v1_test_permit_uuid) EXCEPT (SELECT id,legacy_id FROM academic_legacy_permits)) THEN RAISE EXCEPTION 'UUID changed'; END IF; END $$;
INSERT INTO legacy_v1."Permit" SELECT 'synthetic-rollback-probe',"studentId","createdByUserId","startDate","endDate","allowedSlots","permitSTatus",reason,"createdAt","updatedAt" FROM legacy_v1."Permit" ORDER BY id LIMIT 1;
UPDATE legacy_v1."Absence" SET status='SICK' WHERE id=(SELECT id FROM legacy_v1."Absence" WHERE status<>'SICK' ORDER BY id LIMIT 1);
SQL
 if run_combined; then printf 'History drift was not rejected.\n' >&2; exit 1; fi
 docker exec "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c "DO \$\$ BEGIN IF EXISTS(SELECT 1 FROM academic_legacy_permits WHERE legacy_id='synthetic-rollback-probe') THEN RAISE EXCEPTION 'Combined rollback failed'; END IF; END \$\$" >"$work/test.out" 2>"$work/test.err" || { printf 'Combined rollback verification failed.\n' >&2; exit 1; }
fi
result=$(docker exec "$target_cid" psql -X -q -A -t -F '|' -U "$target_user" -d "$target_db" -c "SELECT (SELECT count(*) FROM academic_legacy_attendance_records),(SELECT count(*) FROM academic_legacy_teacher_attendance_records),(SELECT count(*) FROM academic_legacy_permits)")
printf 'V1 history rehearsal %s: student|teacher|permits = %s\n' "$mode" "$result"

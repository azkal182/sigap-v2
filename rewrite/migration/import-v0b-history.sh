#!/usr/bin/env bash
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd -P)
[ "$#" = 2 ] || { printf 'Usage: --test|--local backup.sql\n' >&2; exit 2; }
mode=$1; case "$mode" in --test|--local) ;; *) exit 2 ;; esac
source_path=$(realpath -e -- "$2")
case "$source_path" in "$root"/docs/data/*.sql) ;; *) printf 'Invalid source location.\n' >&2; exit 2 ;; esac
source_sha=$(sha256sum "$source_path" | cut -d' ' -f1)
work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-v0b.XXXXXX")
source_cid=''; test_cid=''; target_cid=''; staging_created=0
cleanup() {
 if [ "$staging_created" = 1 ] && [ -n "$target_cid" ]; then docker exec "$target_cid" psql -X -q -U "$target_user" -d "$target_db" -c 'DROP SCHEMA IF EXISTS legacy_v0b CASCADE' >"$work/cleanup.out" 2>"$work/cleanup.err" || printf 'Staging cleanup failed; inspect target.\n' >&2; fi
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
 docker exec -i "$test_cid" pg_restore -U sigap_test -d sigap_test --no-owner --no-privileges < "$work/preview.dump" >"$work/restore-target.out" 2>"$work/restore-target.err" || { printf 'Preview clone restore failed.\n' >&2; exit 1; }
 target_cid=$test_cid; target_user=sigap_test; target_db=sigap_test
 exists=$(docker exec "$target_cid" psql -X -q -A -t -U "$target_user" -d "$target_db" -c "SELECT to_regclass('academic_student_class_history') IS NOT NULL")
 if [ "$exists" = f ]; then docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" < "$root/rewrite/backend/migrations/20261203000002_v0b_student_history.sql" >"$work/schema.out" 2>"$work/schema.err" || { printf 'Schema rehearsal failed.\n' >&2; exit 1; }; fi
else
 target_cid=$preview_cid; target_user=sigap_rewrite_dev; target_db=sigap_rewrite_dev
 applied=$(docker exec "$target_cid" psql -X -q -A -t -U "$target_user" -d "$target_db" -c "SELECT count(*) FROM _sqlx_migrations WHERE version=20261203000002 AND success")
 [ "$applied" = 1 ] || { printf 'V0b migration is not applied.\n' >&2; exit 1; }
fi
exists=$(docker exec "$target_cid" psql -X -q -A -t -U "$target_user" -d "$target_db" -c "SELECT count(*) FROM pg_namespace WHERE nspname='legacy_v0b'")
[ "$exists" = 0 ] || { printf 'Target staging exists; import refused.\n' >&2; exit 1; }
source_cid=$(docker run -d --rm --network none --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=2g -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16)
for _ in $(seq 1 60); do docker exec "$source_cid" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1 && break; sleep 1; done
docker exec "$source_cid" createdb -U postgres legacy
docker exec -i "$source_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy < "$source_path" >"$work/restore-source.out" 2>"$work/restore-source.err" || { printf 'Backup restore failed.\n' >&2; exit 1; }
docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" >"$work/stage.out" 2>"$work/stage.err" <<'SQL'
BEGIN;
CREATE SCHEMA legacy_v0b;
CREATE TABLE legacy_v0b."ExcludedStudent"(id text PRIMARY KEY,nis text NOT NULL,id_anggota text,name text NOT NULL,gender text,status text);
CREATE TABLE legacy_v0b."Student"(id text PRIMARY KEY,"exitDate" timestamp,"exitReason" text,"exitNotes" text);
CREATE TABLE legacy_v0b."History"(id text PRIMARY KEY,"studentId" text NOT NULL,"classId" text NOT NULL,"startDate" timestamp NOT NULL,"endDate" timestamp,status text NOT NULL,score integer,"classNameAtThatTime" text,"classTeacherAtThatTime" text,"dormNameAtThatTime" text,"trackNameAtThatTime" text,"createdAt" timestamp NOT NULL,"updatedAt" timestamp NOT NULL);
CREATE TABLE legacy_v0b."DormitoryHistory"(id text PRIMARY KEY,"studentId" text NOT NULL,"dormitoryId" text NOT NULL,"startDate" timestamp NOT NULL,"endDate" timestamp,status text NOT NULL,"dormNameAtThatTime" text NOT NULL,"createdAt" timestamp NOT NULL,"updatedAt" timestamp NOT NULL);
COMMIT;
SQL
staging_created=1
for kind in Student History DormitoryHistory; do
 if [ "$kind" = Student ]; then
  columns='id,"exitDate","exitReason","exitNotes"'
  source_columns='s.id,s."exitDate",s."exitReason",s."exitNotes"'
  source_from='public."Student" s'
 elif [ "$kind" = History ]; then
  columns='id,"studentId","classId","startDate","endDate",status,score,"classNameAtThatTime","classTeacherAtThatTime","dormNameAtThatTime","trackNameAtThatTime","createdAt","updatedAt"'
  source_columns='h.id,h."studentId",h."classId",h."startDate",h."endDate",h.status::text,h.score,h."classNameAtThatTime",h."classTeacherAtThatTime",h."dormNameAtThatTime",h."trackNameAtThatTime",h."createdAt",h."updatedAt"'
 else
  columns='id,"studentId","dormitoryId","startDate","endDate",status,"dormNameAtThatTime","createdAt","updatedAt"'
  source_columns='h.id,h."studentId",h."dormitoryId",h."startDate",h."endDate",h.status::text,h."dormNameAtThatTime",h."createdAt",h."updatedAt"'
 fi
 if [ "$kind" != Student ]; then source_from="public.\"$kind\" h JOIN public.\"Student\" s ON s.id=h.\"studentId\""; fi
 docker exec "$source_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c "COPY (SELECT $source_columns FROM $source_from WHERE s.\"dormitoryId\" IS NOT NULL OR EXISTS (SELECT 1 FROM public.\"DormitoryHistory\" dh WHERE dh.\"studentId\"=s.id)) TO STDOUT" 2>"$work/export.err" | docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c "COPY legacy_v0b.\"$kind\" ($columns) FROM STDIN" >"$work/copy.out" 2>"$work/copy.err" || { printf 'History staging failed.\n' >&2; exit 1; }
done
# Rows excluded by policy are staged only for non-destructive reconciliation of older preview imports.
docker exec "$source_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c 'COPY (SELECT s.id,s.nis,s.id_anggota,s.name,s.gender::text,s.status::text FROM public."Student" s WHERE s."dormitoryId" IS NULL AND NOT EXISTS(SELECT 1 FROM public."DormitoryHistory" dh WHERE dh."studentId"=s.id)) TO STDOUT' 2>"$work/export.err" | docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c 'COPY legacy_v0b."ExcludedStudent" (id,nis,id_anggota,name,gender,status) FROM STDIN' >"$work/copy.out" 2>"$work/copy.err" || { printf 'Excluded-student staging failed.\n' >&2; exit 1; }
run_import() { docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -v source_sha256="$source_sha" -U "$target_user" -d "$target_db" < "$root/rewrite/migration/v0b-history-import.sql" >"$work/import.out" 2>"$work/import.err"; }
run_import || { printf 'History import rejected or failed; no partial transaction committed.\n' >&2; exit 1; }
if [ "$mode" = --test ]; then
 docker exec "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c 'CREATE TABLE v0b_test_id_snapshot AS SELECT legacy_id,id FROM academic_student_class_history WHERE legacy_id IS NOT NULL UNION ALL SELECT legacy_id,id FROM academic_student_dormitory_history WHERE legacy_id IS NOT NULL' >"$work/test.out" 2>"$work/test.err"
 run_import || { printf 'History replay failed.\n' >&2; exit 1; }
 excluded_present=$(docker exec "$target_cid" psql -X -q -A -t -U "$target_user" -d "$target_db" -c 'SELECT EXISTS(SELECT 1 FROM legacy_v0b."ExcludedStudent" l JOIN academic_students s ON s.legacy_id=l.id)')
 if [ "$excluded_present" = t ]; then
  docker exec "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c 'CREATE TABLE v0b_test_excluded AS SELECT l.id,l.name FROM legacy_v0b."ExcludedStudent" l JOIN academic_students s ON s.legacy_id=l.id ORDER BY l.id LIMIT 1; UPDATE legacy_v0b."ExcludedStudent" l SET name=l.name || chr(88) FROM v0b_test_excluded t WHERE t.id=l.id' >"$work/test.out" 2>"$work/test.err"
  if run_import; then printf 'Excluded preview drift was not rejected.\n' >&2; exit 1; fi
  docker exec "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c 'UPDATE legacy_v0b."ExcludedStudent" l SET name=t.name FROM v0b_test_excluded t WHERE t.id=l.id; DROP TABLE v0b_test_excluded' >"$work/test.out" 2>"$work/test.err"
 fi
 docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" >"$work/test.out" 2>"$work/test.err" <<'SQL'
DO $$ BEGIN IF EXISTS ((SELECT legacy_id,id FROM v0b_test_id_snapshot) EXCEPT (SELECT legacy_id,id FROM academic_student_class_history WHERE legacy_id IS NOT NULL UNION ALL SELECT legacy_id,id FROM academic_student_dormitory_history WHERE legacy_id IS NOT NULL)) THEN RAISE EXCEPTION 'UUID changed'; END IF; END $$;
UPDATE legacy_v0b."History" SET status='SYNTHETIC_DRIFT' WHERE id=(SELECT min(id) FROM legacy_v0b."History");
SQL
 if run_import; then printf 'History drift was not rejected.\n' >&2; exit 1; fi
fi
result=$(docker exec "$target_cid" psql -X -q -A -t -F '|' -U "$target_user" -d "$target_db" -c "SELECT (SELECT count(*) FROM academic_student_class_history WHERE legacy_id IS NOT NULL),(SELECT count(*) FROM academic_student_dormitory_history WHERE legacy_id IS NOT NULL)")
printf 'History import %s: class|dormitory = %s\n' "$mode" "$result"

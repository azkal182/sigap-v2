#!/usr/bin/env bash
# Initial import only. Source: local backup restored to a disposable isolated DB.
# Target: either a new disposable fixture DB or the dedicated compose rewrite DB.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd -P)
[ "$#" = 2 ] || { printf 'Usage: bash rewrite/migration/import-v0-local.sh --test|--local <backup.sql>\n' >&2; exit 2; }
mode=$1
case "$mode" in --test|--local) ;; *) exit 2 ;; esac
source_path=$(realpath -e -- "$2")
case "$source_path" in "$root"/docs/data/*.sql) ;; *) printf 'Source must be a backup under docs/data.\n' >&2; exit 2 ;; esac
[ -f "$source_path" ] || exit 2
source_sha=$(sha256sum "$source_path" | cut -d' ' -f1)
work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-local-import.XXXXXX")
source_cid=''; target_cid=''; test_cid=''; staging_created=0
cleanup() {
  if [ "$staging_created" = 1 ] && [ -n "$target_cid" ]; then docker exec "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c 'DROP SCHEMA IF EXISTS legacy_import CASCADE' >"$work/cleanup.out" 2>"$work/cleanup.err" || printf 'Cleanup of temporary staging failed; inspect the dedicated target.\n' >&2; fi
  if [ -n "$source_cid" ]; then docker rm -f "$source_cid" >/dev/null 2>&1 || true; fi
  if [ -n "$test_cid" ]; then docker rm -f "$test_cid" >/dev/null 2>&1 || true; fi
  rm -rf -- "$work"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
if [ "$mode" = --local ]; then
  target_cid=$(docker compose -f "$root/rewrite/compose.yaml" --project-directory "$root/rewrite" ps -q db-rewrite)
  [ -n "$target_cid" ] || { printf 'Dedicated rewrite database is not running.\n' >&2; exit 1; }
  project=$(docker inspect -f '{{ index .Config.Labels "com.docker.compose.project" }}' "$target_cid")
  service=$(docker inspect -f '{{ index .Config.Labels "com.docker.compose.service" }}' "$target_cid")
  port=$(docker port "$target_cid" 5432/tcp)
  [ "$project" = sigap-rewrite-local ] && [ "$service" = db-rewrite ] && [ "$port" = 127.0.0.1:55432 ] || { printf 'Unexpected rewrite container or port.\n' >&2; exit 1; }
  target_db=sigap_rewrite_dev; target_user=sigap_rewrite_dev
else
  test_cid=$(docker run -d --rm --network none --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=512m -e POSTGRES_USER=sigap_test -e POSTGRES_DB=sigap_test -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16)
  target_cid=$test_cid; target_db=sigap_test; target_user=sigap_test
  for _ in $(seq 1 60); do docker exec "$target_cid" pg_isready -h 127.0.0.1 -U "$target_user" -d "$target_db" >/dev/null 2>&1 && break; sleep 1; done
  for file in "$root"/rewrite/backend/migrations/*.sql; do docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" < "$file" >"$work/schema.out" 2>"$work/schema.err" || { printf 'Test schema failed; details suppressed.\n' >&2; exit 1; }; done
fi
# Refuse to touch pre-existing data or staging. No persistent target is reset.
preflight=$(docker exec "$target_cid" psql -X -q -A -t -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c "SELECT (SELECT count(*) FROM identity_users)+(SELECT count(*) FROM identity_roles)+(SELECT count(*) FROM access_permissions WHERE NOT ((resource='audit' AND action='view' AND legacy_id IS NULL) OR (resource='attendance' AND action IN ('view','create','correct','monitor') AND legacy_id IS NULL) OR (resource='shadow' AND action='monitor' AND legacy_id IS NULL) OR (resource='security.gate' AND action IN ('view','record','correct') AND legacy_id IS NULL) OR (resource='health.visit' AND action IN ('view','record','correct') AND legacy_id IS NULL) OR (resource='academic.registration-test' AND action IN ('view','create','update','correct') AND legacy_id IS NULL) OR (resource='report-attend' AND action='view' AND legacy_id IS NULL) OR (resource='dormitory.report' AND action='view' AND legacy_id IS NULL) OR (resource='integration' AND action='manage' AND legacy_id IS NULL) OR (resource='leadership' AND action='view' AND legacy_id IS NULL) OR (resource='leadership.list' AND action IN ('view','create','update','delete') AND legacy_id IS NULL) OR (resource='leadership.term' AND action IN ('view','create','update') AND legacy_id IS NULL) OR (resource='survey' AND action='manage' AND legacy_id IS NULL)))+(SELECT count(*) FROM academic_students)+(SELECT count(*) FROM academic_dormitories)+(SELECT count(*) FROM academic_tracks)+(SELECT count(*) FROM academic_classes)+(SELECT count(*) FROM pg_namespace WHERE nspname='legacy_import')" 2>"$work/preflight.err")
[ "$preflight" = 0 ] || { printf 'Target has existing application or staging data; import refused.\n' >&2; exit 1; }
source_cid=$(docker run -d --rm --network none --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=2g -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16)
for _ in $(seq 1 60); do docker exec "$source_cid" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1 && break; sleep 1; done
docker exec "$source_cid" createdb -U postgres legacy
if ! docker exec -i "$source_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy < "$source_path" >"$work/restore.out" 2>"$work/restore.err"; then printf 'Restore failed; private details suppressed.\n' >&2; exit 1; fi
if ! docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" >"$work/stage.out" 2>"$work/stage.err" <<'SQL'
BEGIN;
CREATE SCHEMA legacy_import;
CREATE TABLE legacy_import."Role" (id text PRIMARY KEY, name text NOT NULL, "canEdit" boolean);
CREATE TABLE legacy_import."User" (id text PRIMARY KEY, "roleId" text NOT NULL, username text NOT NULL, name text NOT NULL, password text NOT NULL, "mustChangeCredentials" boolean NOT NULL);
CREATE TABLE legacy_import."Permission" (id text PRIMARY KEY, resource text NOT NULL, action text NOT NULL, name text NOT NULL, label text);
CREATE TABLE legacy_import."Dormitory" (id text PRIMARY KEY, name text NOT NULL, gender text);
CREATE TABLE legacy_import."RolePermission" ("roleId" text NOT NULL, permission_id text NOT NULL);
CREATE TABLE legacy_import."UserPermission" ("userId" text NOT NULL, permission_id text NOT NULL, allow boolean NOT NULL);
CREATE TABLE legacy_import."UserDormitory" ("userId" text NOT NULL, dormitory_id text NOT NULL);
CREATE TABLE legacy_import.role_dormitory ("roleId" text NOT NULL, dormitory_id text NOT NULL);
CREATE TABLE legacy_import."Track" (id text PRIMARY KEY, name text NOT NULL);
CREATE TABLE legacy_import."Class" (id text PRIMARY KEY, name text NOT NULL, "dormitoryId" text NOT NULL, "trackId" text NOT NULL);
CREATE TABLE legacy_import."Student" (id text PRIMARY KEY, nis text NOT NULL, id_anggota text, name text NOT NULL, gender text, status text, "dormitoryId" text);
CREATE TABLE legacy_import."History" (id text PRIMARY KEY, "studentId" text NOT NULL, "classId" text NOT NULL, status text NOT NULL, "startDate" timestamp NOT NULL);
CREATE TABLE legacy_import."DormitoryHistory" ("studentId" text NOT NULL);
COMMIT;
SQL
then printf 'Staging setup failed; details suppressed.\n' >&2; exit 1; fi
staging_created=1
for kind in Role User Permission Dormitory RolePermission UserPermission UserDormitory role_dormitory Track Class Student History DormitoryHistory; do
  case "$kind" in
    Role) columns='id,name,"canEdit"'; source_table='public."Role"'; source_columns="$columns" ;;
    User) columns='id,"roleId",username,name,password,"mustChangeCredentials"'; source_table='public."User"'; source_columns="$columns" ;;
    Permission) columns='id,resource,action,name,label'; source_table='public."Permission"'; source_columns="$columns" ;;
    Dormitory) columns='id,name,gender'; source_table='public."Dormitory"'; source_columns='id,name,gender::text' ;;
    RolePermission) columns='"roleId",permission_id'; source_table='public."RolePermission"'; source_columns="$columns" ;;
    UserPermission) columns='"userId",permission_id,allow'; source_table='public."UserPermission"'; source_columns="$columns" ;;
    UserDormitory) columns='"userId",dormitory_id'; source_table='public."UserDormitory"'; source_columns="$columns" ;;
    role_dormitory) columns='"roleId",dormitory_id'; source_table='public.role_dormitory'; source_columns="$columns" ;;
    Track) columns='id,name'; source_table='public."Track"'; source_columns="$columns" ;;
    Class) columns='id,name,"dormitoryId","trackId"'; source_table='public."Class"'; source_columns="$columns" ;;
    Student) columns='id,nis,id_anggota,name,gender,status,"dormitoryId"'; source_table='public."Student"'; source_columns='id,nis,id_anggota,name,gender::text,status::text,"dormitoryId"' ;;
    DormitoryHistory) columns='"studentId"'; source_table='public."DormitoryHistory"'; source_columns="$columns" ;;
    History) columns='id,"studentId","classId",status,"startDate"'; source_table='public."History"'; source_columns='id,"studentId","classId",status::text,"startDate"' ;;
  esac
  if ! docker exec "$source_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c "COPY (SELECT $source_columns FROM $source_table) TO STDOUT" 2>"$work/export.err" | docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c "COPY legacy_import.\"$kind\" ($columns) FROM STDIN" >"$work/import.out" 2>"$work/import.err"; then printf 'Staging failed; private details suppressed.\n' >&2; exit 1; fi
done
if [ "$mode" = --test ]; then
  # Corrupt one temporary staged record, prove that no application data commits,
  # then restore it before running the actual rehearsal.
  docker exec "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c 'CREATE TABLE import_test_saved AS SELECT id,gender FROM legacy_import."Student" WHERE id=(SELECT min(s.id) FROM legacy_import."Student" s WHERE s."dormitoryId" IS NOT NULL OR EXISTS (SELECT 1 FROM legacy_import."DormitoryHistory" dh WHERE dh."studentId"=s.id)); UPDATE legacy_import."Student" SET gender='\''INVALID'\'' WHERE id=(SELECT id FROM import_test_saved)' >"$work/test.out" 2>"$work/test.err"
  if docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -v source_sha256="$source_sha" -U "$target_user" -d "$target_db" < "$root/rewrite/migration/import-v0-local.sql" >"$work/negative.out" 2>"$work/negative.err"; then printf 'Invalid fixture was accepted.\n' >&2; exit 1; fi
  count=$(docker exec "$target_cid" psql -X -q -A -t -U "$target_user" -d "$target_db" -c 'SELECT count(*) FROM identity_users')
  [ "$count" = 0 ] || { printf 'Test rollback failed.\n' >&2; exit 1; }
  docker exec "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c 'UPDATE legacy_import."Student" s SET gender=t.gender FROM import_test_saved t WHERE t.id=s.id; DROP TABLE import_test_saved' >"$work/test-restore.out" 2>"$work/test-restore.err"
fi
if ! docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -v source_sha256="$source_sha" -U "$target_user" -d "$target_db" < "$root/rewrite/migration/import-v0-local.sql" >"$work/map.out" 2>"$work/map.err"; then printf 'Import failed and rolled back; private details suppressed.\n' >&2; exit 1; fi
staging_created=0
result=$(docker exec "$target_cid" psql -X -q -A -t -F '|' -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c "SELECT (SELECT count(*) FROM identity_users),(SELECT count(*) FROM identity_roles),(SELECT count(*) FROM academic_students),(SELECT count(*) FROM academic_students WHERE dormitory_id IS NULL),(SELECT count(*) FROM academic_classes),(SELECT count(*) FROM academic_tracks),(SELECT count(*) FROM local_migration_exceptions),(SELECT count(*) FROM identity_users WHERE enabled)")
printf 'Import %s: users|roles|students|students_without_scope|classes|tracks|exceptions|enabled_users = %s\n' "$mode" "$result"

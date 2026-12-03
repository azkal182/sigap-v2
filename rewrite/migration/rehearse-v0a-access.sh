#!/usr/bin/env bash
# Disposable isolated rehearsal only; emits aggregate data, never source rows.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd -P)
[ "$#" = 1 ] || { printf 'Usage: bash rewrite/migration/rehearse-v0a-access.sh <local-backup.sql>\n' >&2; exit 2; }
source_path=$(realpath -e -- "$1")
case "$source_path" in "$root"/docs/data/*.sql) ;; *) printf 'Source must be a backup under docs/data.\n' >&2; exit 2 ;; esac
[ -f "$source_path" ] || exit 2
work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-v0a-rehearsal.XXXXXX")
cid=''
cleanup() { if [ -n "$cid" ]; then docker rm -f "$cid" >/dev/null 2>&1 || true; fi; rm -rf -- "$work"; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
cid=$(docker run -d --rm --network none --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=2g --env POSTGRES_HOST_AUTH_METHOD=trust postgres:16)
ready=0
for _ in $(seq 1 60); do if docker exec "$cid" pg_isready -U postgres >/dev/null 2>&1; then ready=1; break; fi; sleep 1; done
[ "$ready" = 1 ] || { printf 'Test database unavailable.\n' >&2; exit 1; }
docker exec "$cid" createdb -U postgres sigap_legacy_copy
docker exec "$cid" createdb -U postgres sigap_test
if ! docker exec -i "$cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_legacy_copy < "$source_path" >"$work/restore.out" 2>"$work/restore.err"; then printf 'Restore failed; private details suppressed.\n' >&2; exit 1; fi
for file in 20261130000000_identity.sql 20261130000001_v0_foundation.sql 20261202000000_v0a_admin_audit.sql; do
  if ! docker exec -i "$cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_test < "$root/rewrite/backend/migrations/$file" >"$work/schema.out" 2>"$work/schema.err"; then printf 'Target schema failed; details suppressed.\n' >&2; exit 1; fi
done
if ! docker exec -i "$cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_test >"$work/stage.out" 2>"$work/stage.err" <<'SQL'
CREATE SCHEMA legacy_import;
CREATE TABLE legacy_import."Role" (id text PRIMARY KEY, name text NOT NULL, "canEdit" boolean);
CREATE TABLE legacy_import."User" (id text PRIMARY KEY, "roleId" text NOT NULL, username text NOT NULL, name text NOT NULL, password text NOT NULL, "mustChangeCredentials" boolean NOT NULL);
CREATE TABLE legacy_import."Permission" (id text PRIMARY KEY, resource text NOT NULL, action text NOT NULL, name text NOT NULL, label text);
CREATE TABLE legacy_import."Dormitory" (id text PRIMARY KEY, name text NOT NULL, gender text);
CREATE TABLE legacy_import."RolePermission" ("roleId" text NOT NULL, permission_id text NOT NULL);
CREATE TABLE legacy_import."UserPermission" ("userId" text NOT NULL, permission_id text NOT NULL, allow boolean NOT NULL);
CREATE TABLE legacy_import."UserDormitory" ("userId" text NOT NULL, dormitory_id text NOT NULL);
CREATE TABLE legacy_import.role_dormitory ("roleId" text NOT NULL, dormitory_id text NOT NULL);
SQL
then printf 'Staging setup failed; details suppressed.\n' >&2; exit 1; fi
for kind in Role User Permission Dormitory RolePermission UserPermission UserDormitory role_dormitory; do
  case "$kind" in
    Role) columns='id,name,"canEdit"'; source_table='public."Role"'; source_columns="$columns" ;;
    User) columns='id,"roleId",username,name,password,"mustChangeCredentials"'; source_table='public."User"'; source_columns="$columns" ;;
    Permission) columns='id,resource,action,name,label'; source_table='public."Permission"'; source_columns="$columns" ;;
    Dormitory) columns='id,name,gender'; source_table='public."Dormitory"'; source_columns='id,name,gender::text' ;;
    RolePermission) columns='"roleId",permission_id'; source_table='public."RolePermission"'; source_columns="$columns" ;;
    UserPermission) columns='"userId",permission_id,allow'; source_table='public."UserPermission"'; source_columns="$columns" ;;
    UserDormitory) columns='"userId",dormitory_id'; source_table='public."UserDormitory"'; source_columns="$columns" ;;
    role_dormitory) columns='"roleId",dormitory_id'; source_table='public.role_dormitory'; source_columns="$columns" ;;
  esac
  target_table="legacy_import.\"$kind\""
  if ! docker exec "$cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_legacy_copy -c "COPY (SELECT $source_columns FROM $source_table) TO STDOUT" 2>"$work/export.err" | docker exec -i "$cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_test -c "COPY $target_table ($columns) FROM STDIN" >"$work/import.out" 2>"$work/import.err"; then
    printf 'Access staging failed; private details suppressed.\n' >&2; exit 1
  fi
done
if ! docker exec -i "$cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_test < "$root/rewrite/migration/a0-stage-users.sql" >"$work/users.out" 2>"$work/users.err"; then printf 'Account mapping failed; private details suppressed.\n' >&2; exit 1; fi
for pass in 1 2; do
if ! docker exec -i "$cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_test < "$root/rewrite/migration/v0a-stage-access.sql" >"$work/map.out" 2>"$work/map.err"; then printf 'Access mapping or reconciliation failed; private details suppressed.\n' >&2; exit 1; fi
if [ "$pass" = 1 ]; then docker exec "$cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_test -c 'CREATE TABLE rehearsal_permission_ids AS SELECT id, legacy_id FROM access_permissions; CREATE TABLE rehearsal_dormitory_ids AS SELECT id, legacy_id FROM academic_dormitories' >"$work/snapshot.out" 2>"$work/snapshot.err"; fi
done
# Synthetic drift in isolated staging must be rejected and leave
# the previously staged target unchanged. The source backup is untouched.
docker exec -i "$cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_test >"$work/drift-setup.out" 2>"$work/drift-setup.err" <<'SQL'
CREATE TABLE rehearsal_source_snapshot AS SELECT id,label FROM legacy_import."Permission";
UPDATE legacy_import."Permission" SET label='synthetic-drift' WHERE id=(SELECT min(id) FROM legacy_import."Permission");
SQL
if docker exec -i "$cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_test < "$root/rewrite/migration/v0a-stage-access.sql" >"$work/drift.out" 2>"$work/drift.err"; then printf 'Changed source was incorrectly accepted.\n' >&2; exit 1; fi
docker exec "$cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_test -c 'UPDATE legacy_import."Permission" p SET label=s.label FROM rehearsal_source_snapshot s WHERE p.id=s.id' >"$work/drift-restore.out" 2>"$work/drift-restore.err"
result=$(docker exec "$cid" psql -X -q -A -t -F '|' -v ON_ERROR_STOP=1 -U postgres -d sigap_test -c 'SELECT (SELECT count(*) FROM access_permissions),(SELECT count(*) FROM academic_dormitories),(SELECT count(*) FROM access_role_permissions),(SELECT count(*) FROM access_user_overrides),(SELECT count(*) FROM access_role_dormitories),(SELECT count(*) FROM access_user_dormitories),(SELECT count(*) FROM identity_users WHERE enabled),(SELECT count(*) FROM access_user_groups),(SELECT count(*) FROM rehearsal_permission_ids s FULL JOIN access_permissions t USING(legacy_id) WHERE s.id IS DISTINCT FROM t.id),(SELECT count(*) FROM rehearsal_dormitory_ids s FULL JOIN academic_dormitories t USING(legacy_id) WHERE s.id IS DISTINCT FROM t.id)')
IFS='|' read -r permissions dormitories role_permissions user_overrides role_dormitories user_dormitories enabled groups changed_permissions changed_dormitories <<< "$result"
[ "$enabled" = 0 ] && [ "$groups" = 0 ] && [ "$changed_permissions" = 0 ] && [ "$changed_dormitories" = 0 ] || { printf 'Rehearsal reconciliation failed.\n' >&2; exit 1; }
printf 'V0a rehearsal: permissions=%s dormitories=%s role_permissions=%s user_overrides=%s role_dormitories=%s user_dormitories=%s enabled=%s assigned_groups=%s changed_ids=%s/%s drift_rejected=yes\n' "$permissions" "$dormitories" "$role_permissions" "$user_overrides" "$role_dormitories" "$user_dormitories" "$enabled" "$groups" "$changed_permissions" "$changed_dormitories"

#!/usr/bin/env bash
# Explicit local-only role mapping. Requires Docker; no legacy source is altered.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd -P)
[ "$#" = 1 ] || { printf 'Usage: --test|--local\n' >&2; exit 2; }
case "$1" in --test|--local) ;; *) exit 2 ;; esac
work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-v1-role.XXXXXX")
test_cid=''
cleanup() { if [ -n "$test_cid" ]; then docker rm -f "$test_cid" >/dev/null 2>&1 || true; fi; rm -rf -- "$work"; }
trap cleanup EXIT
preview=$(docker compose -f "$root/rewrite/compose.yaml" --project-directory "$root/rewrite" ps -q db-rewrite)
[ -n "$preview" ] || { printf 'Preview database not running.\n' >&2; exit 1; }
project=$(docker inspect -f '{{ index .Config.Labels "com.docker.compose.project" }}' "$preview")
service=$(docker inspect -f '{{ index .Config.Labels "com.docker.compose.service" }}' "$preview")
port=$(docker port "$preview" 5432/tcp)
[ "$project" = sigap-rewrite-local ] && [ "$service" = db-rewrite ] && [ "$port" = 127.0.0.1:55432 ] || { printf 'Unexpected preview target.\n' >&2; exit 1; }
if [ "$1" = --local ]; then
 backup_dir="$root/rewrite/.local-backups"
 mkdir -p -m 700 "$backup_dir"
 chmod 700 "$backup_dir"
 backup_path=$(mktemp "$backup_dir/v1-role-before.XXXXXXXX.dump")
else
 backup_path="$work/preview.dump"
fi
docker exec "$preview" pg_dump -U sigap_rewrite_dev -d sigap_rewrite_dev -Fc --no-owner --no-privileges > "$backup_path" || { printf 'Preview backup failed.\n' >&2; exit 1; }
test_cid=$(docker run -d --rm --network none --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=512m -e POSTGRES_USER=sigap_test -e POSTGRES_DB=sigap_test -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16)
for _ in $(seq 1 60); do docker exec "$test_cid" pg_isready -h 127.0.0.1 -U sigap_test -d sigap_test >/dev/null 2>&1 && break; sleep 1; done
docker exec -i "$test_cid" pg_restore -U sigap_test -d sigap_test --no-owner --no-privileges < "$backup_path" >"$work/restore.out" 2>"$work/restore.err" || { printf 'Backup restore verification failed.\n' >&2; exit 1; }
apply_clone() { docker exec -i "$test_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test < "$root/rewrite/migration/v1-preview-teacher-permissions.sql" >"$work/rehearsal.out" 2>"$work/rehearsal.err"; }
apply_clone || { printf 'Role mapping rehearsal rejected.\n' >&2; exit 1; }
apply_clone || { printf 'Role mapping replay rejected.\n' >&2; exit 1; }
docker exec "$test_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_test -d sigap_test -c "DO \$\$ BEGIN IF (SELECT count(*) FROM access_role_permissions rp JOIN identity_roles r ON r.id=rp.role_id JOIN access_permissions p ON p.id=rp.permission_id WHERE r.name='PENGAJAR' AND p.resource='attendance' AND p.action IN ('view','create'))<>2 THEN RAISE EXCEPTION 'Missing role permission'; END IF; END \$\$" >"$work/verify.out" 2>"$work/verify.err" || { printf 'Role mapping verification failed.\n' >&2; exit 1; }
if [ "$1" = --local ]; then
 docker exec -i "$preview" psql -X -q -v ON_ERROR_STOP=1 -U sigap_rewrite_dev -d sigap_rewrite_dev < "$root/rewrite/migration/v1-preview-teacher-permissions.sql" >"$work/apply.out" 2>"$work/apply.err" || { printf 'Local role mapping failed; verified backup retained.\n' >&2; exit 1; }
fi
printf 'V1 teacher permission mapping %s passed.\n' "$1"

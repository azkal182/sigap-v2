#!/usr/bin/env bash
# Disposable DBs only. Sensitive source and target data remain inside tmpfs.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd -P)
[ "$#" = 1 ] || { printf 'Usage: bash rewrite/migration/rehearse-a0-users.sh <local-backup.sql>\n' >&2; exit 2; }
source_path=$(realpath -e -- "$1")
case "$source_path" in "$root"/docs/data/*.sql) ;; *) printf 'Source must be a backup under docs/data.\n' >&2; exit 2 ;; esac
[ -f "$source_path" ] || exit 2
docker image inspect postgres:16 >/dev/null 2>&1 || { printf 'Local postgres:16 image required.\n' >&2; exit 1; }
work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-a0-rehearsal.XXXXXX")
cid=''
cleanup() { if [ -n "$cid" ]; then docker rm -f "$cid" >/dev/null 2>&1 || true; fi; rm -rf -- "$work"; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
cid=$(docker run -d --rm --network none --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=2g --env POSTGRES_HOST_AUTH_METHOD=trust --label sigap.a0-rehearsal=ephemeral postgres:16)
ready=0
for _ in $(seq 1 60); do if docker exec "$cid" pg_isready -U postgres >/dev/null 2>&1; then ready=1; break; fi; sleep 1; done
[ "$ready" = 1 ] || { printf 'Test database unavailable.\n' >&2; exit 1; }
docker exec "$cid" createdb -U postgres sigap_legacy_copy
docker exec "$cid" createdb -U postgres sigap_test
if ! docker exec -i "$cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_legacy_copy < "$source_path" >"$work/restore.out" 2>"$work/restore.err"; then
  printf 'Restore failed; details suppressed because source may contain private data.\n' >&2; exit 1
fi
if ! docker exec -i "$cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_test < "$root/rewrite/backend/migrations/20261130000000_identity.sql" >"$work/schema.out" 2>"$work/schema.err"; then
  printf 'Target schema failed; details suppressed.\n' >&2; exit 1
fi
docker exec "$cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_test -c 'CREATE SCHEMA legacy_import; CREATE TABLE legacy_import."Role" (id text PRIMARY KEY, name text NOT NULL, "canEdit" boolean); CREATE TABLE legacy_import."User" (id text PRIMARY KEY, "roleId" text NOT NULL, username text NOT NULL, name text NOT NULL, password text NOT NULL, "mustChangeCredentials" boolean NOT NULL)' >"$work/stage.out" 2>"$work/stage.err"
for kind in Role User; do
  if [ "$kind" = Role ]; then columns='id,name,"canEdit"'; else columns='id,"roleId",username,name,password,"mustChangeCredentials"'; fi
  if ! docker exec "$cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_legacy_copy -c "COPY (SELECT $columns FROM public.\"$kind\") TO STDOUT" 2>"$work/export.err" | docker exec -i "$cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_test -c "COPY legacy_import.\"$kind\" ($columns) FROM STDIN" >"$work/import.out" 2>"$work/import.err"; then
    printf 'Account staging failed; details suppressed.\n' >&2; exit 1
  fi
done
for pass in 1 2; do
  if ! docker exec -i "$cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_test < "$root/rewrite/migration/a0-stage-users.sql" >"$work/migrate.out" 2>"$work/migrate.err"; then
    printf 'Account reconciliation failed; details suppressed.\n' >&2; exit 1
  fi
  if [ "$pass" = 1 ]; then
    docker exec "$cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_test -c 'CREATE TABLE rehearsal_uuid_snapshot AS SELECT legacy_id, id FROM identity_users; CREATE TABLE rehearsal_role_uuid_snapshot AS SELECT legacy_id, id FROM identity_roles' >"$work/snapshot.out" 2>"$work/snapshot.err"
  fi
done
# Report aggregate values only; do not print usernames, hashes, or source IDs.
result=$(docker exec "$cid" psql -X -q -A -t -F '|' -v ON_ERROR_STOP=1 -U postgres -d sigap_test -c "SELECT (SELECT count(*) FROM legacy_import.\"User\"),(SELECT count(*) FROM identity_users),(SELECT count(*) FROM identity_users WHERE enabled),(SELECT count(*) FROM legacy_import.\"Role\"),(SELECT count(*) FROM identity_roles),(SELECT count(*) FROM identity_users u FULL JOIN rehearsal_uuid_snapshot s USING (legacy_id) WHERE u.id IS DISTINCT FROM s.id),(SELECT count(*) FROM identity_roles r FULL JOIN rehearsal_role_uuid_snapshot s USING (legacy_id) WHERE r.id IS DISTINCT FROM s.id),(SELECT count(*) FROM (SELECT lower(btrim(username)) FROM legacy_import.\"User\" GROUP BY 1 HAVING count(*)>1) c)")
IFS='|' read -r source_users target_users enabled source_roles target_roles changed_users changed_roles collision_groups <<< "$result"
[ "$source_users" = "$target_users" ] && [ "$source_roles" = "$target_roles" ] && [ "$enabled" = 0 ] && [ "$changed_users" = 0 ] && [ "$changed_roles" = 0 ] || { printf 'Reconciliation check failed.\n' >&2; exit 1; }
printf 'A0 rehearsal: users=%s roles=%s enabled=%s changed_user_ids=%s changed_role_ids=%s collision_groups_lower_trim=%s\n' "$source_users" "$source_roles" "$enabled" "$changed_users" "$changed_roles" "$collision_groups"
checks=$(docker exec -i "$cid" psql -X -q -A -t -F '|' -v ON_ERROR_STOP=1 -U postgres -d sigap_test <<'SQL'
SELECT
  count(*) FILTER (WHERE password_hash !~ '^\$2[aby]\$(0[4-9]|1[0-4])\$[./A-Za-z0-9]{53}$'),
  count(*) FILTER (WHERE octet_length(username) > 255),
  count(*) FILTER (WHERE octet_length(username) <> char_length(username)),
  count(*) FILTER (WHERE role_id IS NULL)
FROM identity_users;
SQL
)
IFS='|' read -r unsupported_hashes oversized_usernames multibyte_usernames missing_roles <<< "$checks"
printf 'A0 eligibility: unsupported_hash_format_or_cost=%s oversized_usernames=%s multibyte_usernames=%s missing_roles=%s\n' "$unsupported_hashes" "$oversized_usernames" "$multibyte_usernames" "$missing_roles"
if ! docker exec -i "$cid" psql -X -q -A -t -F '|' -v ON_ERROR_STOP=1 -U postgres -d sigap_test < "$root/rewrite/migration/a0-activation-rehearsal.sql" >"$work/activation.out" 2>"$work/activation.err"; then
  printf 'Activation simulation failed; details suppressed.\n' >&2; exit 1
fi
cat "$work/activation.out"
enabled_after=$(docker exec "$cid" psql -X -q -A -t -v ON_ERROR_STOP=1 -U postgres -d sigap_test -c 'SELECT count(*) FROM identity_users WHERE enabled')
[ "$enabled_after" = 0 ] || { printf 'Activation simulation did not roll back.\n' >&2; exit 1; }
printf 'activation_rollback_verified\n'

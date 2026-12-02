#!/usr/bin/env bash
# Read a local backup only in an isolated, disposable tmpfs database; report aggregates only.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd -P)
[ "$#" = 1 ] || { printf 'Usage: bash rewrite/migration/rehearse-v0-students.sh <local-backup.sql>\n' >&2; exit 2; }
source_path=$(realpath -e -- "$1")
case "$source_path" in "$root"/docs/data/*.sql) ;; *) printf 'Source must be a backup under docs/data.\n' >&2; exit 2 ;; esac
work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-v0-rehearsal.XXXXXX")
cid=''
cleanup() { if [ -n "$cid" ]; then docker rm -f "$cid" >/dev/null 2>&1 || true; fi; rm -rf -- "$work"; }
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
cid=$(docker run -d --rm --network none --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=2g --env POSTGRES_HOST_AUTH_METHOD=trust postgres:16)
ready=0
for _ in $(seq 1 60); do if docker exec "$cid" pg_isready -U postgres >/dev/null 2>&1; then ready=1; break; fi; sleep 1; done
[ "$ready" = 1 ]
docker exec "$cid" createdb -U postgres sigap_rehearsal
if ! docker exec -i "$cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_rehearsal < "$source_path" >"$work/restore.out" 2>"$work/restore.err"; then printf 'Restore failed; private details suppressed.\n' >&2; exit 1; fi
for file in 20261130000000_identity.sql 20261130000001_v0_foundation.sql; do
  if ! docker exec -i "$cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_rehearsal < "$root/rewrite/backend/migrations/$file" >"$work/schema.out" 2>"$work/schema.err"; then printf 'Schema creation failed; details suppressed.\n' >&2; exit 1; fi
done
if ! docker exec -i "$cid" psql -X -q -A -t -F '|' -v ON_ERROR_STOP=1 -U postgres -d sigap_rehearsal >"$work/result" 2>"$work/query.err" <<'SQL'
BEGIN;
-- This deliberately exercises only records with an unambiguous direct placement.
-- It does not infer class or migrate academic and dormitory history.
INSERT INTO academic_dormitories(id,legacy_id,name,group_scope)
SELECT gen_random_uuid(), id, name, gender::text FROM "Dormitory" WHERE gender::text IN ('PUTRA','PUTRI');
CREATE TEMP TABLE candidate AS
SELECT s.id, s.nis, s.id_anggota, s.name, s.gender::text AS gender, s.status::text AS status, d.id AS dormitory_id
FROM "Student" s JOIN academic_dormitories d ON d.legacy_id=s."dormitoryId" AND d.group_scope=s.gender::text
WHERE s.status::text IN ('ACTIVE','INACTIVE','TRANSFERRED','GRADUATED') ORDER BY s.id LIMIT 100;
INSERT INTO academic_students(id,legacy_id,nis,external_member_id,name,group_scope,status,dormitory_id)
SELECT gen_random_uuid(), id, nis, id_anggota, name, gender, status, dormitory_id FROM candidate;
CREATE TEMP TABLE snapshot AS SELECT legacy_id,id FROM academic_students;
INSERT INTO academic_students(id,legacy_id,nis,external_member_id,name,group_scope,status,dormitory_id)
SELECT gen_random_uuid(), id, nis, id_anggota, name, gender, status, dormitory_id FROM candidate ON CONFLICT (legacy_id) DO NOTHING;
DO $$ BEGIN
 IF (SELECT count(*) FROM candidate) <> (SELECT count(*) FROM academic_students) OR EXISTS (SELECT 1 FROM snapshot x JOIN academic_students y USING (legacy_id) WHERE x.id <> y.id) THEN RAISE EXCEPTION 'reconciliation failed'; END IF;
END $$;
SELECT (SELECT count(*) FROM candidate), (SELECT count(*) FROM academic_students), (SELECT count(*) FROM snapshot x JOIN academic_students y USING (legacy_id) WHERE x.id<>y.id);
ROLLBACK;
SQL
then printf 'V0 rehearsal failed; private details suppressed.\n' >&2; exit 1; fi
result=$(cat "$work/result")
IFS='|' read -r source_count target_count changed <<< "$result"
[ "$source_count" -gt 0 ] && [ "$source_count" = "$target_count" ] && [ "$changed" = 0 ] || { printf 'V0 rehearsal reconciliation failed.\n' >&2; exit 1; }
printf 'V0 subset rehearsal: candidates=%s mapped=%s changed_uuid=%s; transaction rolled back.\n' "$source_count" "$target_count" "$changed"

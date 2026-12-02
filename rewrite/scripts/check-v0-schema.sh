#!/usr/bin/env bash
# Synthetic database only. No host volumes or legacy backup.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd -P)
work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-v0-schema.XXXXXX")
cid=''
cleanup() { if [ -n "$cid" ]; then docker rm -f "$cid" >/dev/null 2>&1 || true; fi; rm -rf -- "$work"; }
trap cleanup EXIT
cid=$(docker run -d --rm --network none --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=128m -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17-alpine)
ready=0
for _ in $(seq 1 60); do if docker exec "$cid" pg_isready -U postgres >/dev/null 2>&1; then ready=1; break; fi; sleep 1; done
[ "$ready" = 1 ]
docker exec "$cid" createdb -U postgres sigap_test
for sql in "$root/backend/migrations/20261130000000_identity.sql" "$root/backend/migrations/20261130000001_v0_foundation.sql"; do
  if ! docker exec -i "$cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_test < "$sql" >"$work/schema.out" 2>"$work/schema.err"; then printf 'Schema test failed.\n' >&2; exit 1; fi
done
docker exec -i "$cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d sigap_test >"$work/test.out" 2>"$work/test.err" <<'SQL'
INSERT INTO academic_dormitories (id,name,group_scope) VALUES
 ('00000000-0000-4000-8000-000000000001','Asrama Sintetis A','PUTRA'),
 ('00000000-0000-4000-8000-000000000002','Asrama Sintetis B','PUTRI');
INSERT INTO academic_tracks (id,name) VALUES ('00000000-0000-4000-8000-000000000003','Fan Sintetis');
INSERT INTO academic_classes (id,name,dormitory_id,track_id) VALUES
 ('00000000-0000-4000-8000-000000000004','Kelas Sintetis','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003');
INSERT INTO academic_students (id,nis,name,group_scope,status,dormitory_id,class_id) VALUES
 ('00000000-0000-4000-8000-000000000005','NIS-UJI-1','Santri Sintetis','PUTRA','ACTIVE','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004');
DO $$
BEGIN
  BEGIN
    INSERT INTO academic_students (id,nis,name,group_scope,status,dormitory_id) VALUES
      ('00000000-0000-4000-8000-000000000006','NIS-UJI-2','Santri Sintetis','PUTRI','ACTIVE','00000000-0000-4000-8000-000000000001');
    RAISE EXCEPTION 'cross-group dormitory accepted';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO academic_students (id,nis,name,group_scope,status,dormitory_id,class_id) VALUES
      ('00000000-0000-4000-8000-000000000007','NIS-UJI-3','Santri Sintetis','PUTRI','ACTIVE','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000004');
    RAISE EXCEPTION 'cross-dormitory class accepted';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
END $$;
SQL
printf 'V0 schema: synthetic valid placement and cross-scope constraint checks passed.\n'

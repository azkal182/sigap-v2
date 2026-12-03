#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd -P)
cid=''
cleanup() { if [ -n "$cid" ]; then docker rm -f "$cid" >/dev/null 2>&1 || true; fi; }
trap cleanup EXIT
cid=$(docker run -d --rm --network none --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=128m -e POSTGRES_USER=sigap_test -e POSTGRES_PASSWORD=synthetic_test_only -e POSTGRES_DB=sigap_test postgres:17-alpine)
ready=0
for _ in $(seq 1 60); do if docker exec "$cid" pg_isready -U sigap_test -d sigap_test >/dev/null 2>&1; then ready=1; break; fi; sleep 1; done
[ "$ready" = 1 ]
psql=(docker exec -i "$cid" psql -U sigap_test -d sigap_test -v ON_ERROR_STOP=1 -q)
for file in "$root"/backend/migrations/*.sql; do
 case "$file" in *20261203000001_v0f_scope.sql) break;; esac
 "${psql[@]}" < "$file"
done
"${psql[@]}" <<'SQL'
INSERT INTO identity_roles(id,name) VALUES ('00000000-0000-4000-8000-000000000101','Synthetic');
INSERT INTO identity_users(id,username,display_name,password_hash,enabled,role_id) VALUES
('00000000-0000-4000-8000-000000000001','synthetic-1','Synthetic','synthetic',true,'00000000-0000-4000-8000-000000000101'),
('00000000-0000-4000-8000-000000000002','synthetic-2','Synthetic','synthetic',false,'00000000-0000-4000-8000-000000000101');
INSERT INTO academic_dormitories(id,name,group_scope) VALUES
('00000000-0000-4000-8000-000000000301','Synthetic A','PUTRA'),
('00000000-0000-4000-8000-000000000302','Synthetic B','PUTRI');
INSERT INTO access_role_dormitories VALUES
('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000301'),
('00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000302');
INSERT INTO access_user_dormitories VALUES ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000301');
INSERT INTO access_user_groups VALUES ('00000000-0000-4000-8000-000000000001','PUTRA');
SQL
{ printf 'BEGIN;\n'; cat "$root/backend/migrations/20261203000001_v0f_scope.sql"; printf 'ROLLBACK;\n'; } | "${psql[@]}"
"${psql[@]}" <<'SQL'
DO $$ BEGIN IF (SELECT count(*) FROM access_role_dormitories)<>2 OR (SELECT count(*) FROM access_user_dormitories)<>1 OR EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='identity_users' AND column_name='all_dormitories') THEN RAISE EXCEPTION 'rollback failed'; END IF; END $$;
SQL
{ printf 'BEGIN;\n'; cat "$root/backend/migrations/20261203000001_v0f_scope.sql"; printf 'COMMIT;\n'; } | "${psql[@]}"
"${psql[@]}" <<'SQL'
DO $$ BEGIN
 IF (SELECT count(*) FROM access_user_dormitories)<>1 OR (SELECT count(*) FROM access_role_dormitories)<>0 OR (SELECT count(*) FROM access_scope_transition_grants)<>5 OR (SELECT count(*) FROM access_scope_review)<>3 OR EXISTS (SELECT 1 FROM identity_users WHERE all_dormitories) THEN RAISE EXCEPTION 'migration mismatch'; END IF;
 IF (SELECT enabled FROM identity_users WHERE username='synthetic-2') THEN RAISE EXCEPTION 'account activated'; END IF;
END $$;
INSERT INTO access_user_groups VALUES ('00000000-0000-4000-8000-000000000001','PUTRI');
DO $$ BEGIN IF (SELECT count(*) FROM access_effective_dormitories('00000000-0000-4000-8000-000000000001'))<>1 THEN RAISE EXCEPTION 'dormant grant activated'; END IF; END $$;
UPDATE identity_users SET all_dormitories=true WHERE username='synthetic-1';
INSERT INTO academic_dormitories(id,name,group_scope) VALUES ('00000000-0000-4000-8000-000000000303','Synthetic C','PUTRA');
DO $$ BEGIN IF (SELECT count(*) FROM access_effective_dormitories('00000000-0000-4000-8000-000000000001'))<>3 THEN RAISE EXCEPTION 'full scope missing new dorm'; END IF; END $$;
SQL
printf 'V0f migration: synthetic provenance, rollback, dormant scope and new dorm passed.\n'

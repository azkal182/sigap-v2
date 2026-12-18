#!/usr/bin/env bash
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd -P)
[ "$#" = 2 ] || { printf 'Usage: --test|--local backup.sql\n' >&2; exit 2; }
mode=$1; case "$mode" in --test|--local) ;; *) exit 2 ;; esac
source_path=$(realpath -e -- "$2")
case "$source_path" in "$root"/docs/data/*.sql) ;; *) printf 'Invalid source location.\n' >&2; exit 2 ;; esac
source_sha=$(sha256sum "$source_path" | cut -d' ' -f1)
work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-v0c.XXXXXX")
source_cid=''; test_cid=''; target_cid=''; staging_created=0
cleanup() {
 if [ "$staging_created" = 1 ] && [ -n "$target_cid" ]; then docker exec "$target_cid" psql -X -q -U "$target_user" -d "$target_db" -c 'DROP SCHEMA IF EXISTS legacy_v0c CASCADE' >"$work/cleanup.out" 2>"$work/cleanup.err" || printf 'Staging cleanup failed; inspect target.\n' >&2; fi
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
 exists=$(docker exec "$target_cid" psql -X -q -A -t -U "$target_user" -d "$target_db" -c "SELECT to_regclass('academic_structure_legacy_snapshots') IS NOT NULL")
 if [ "$exists" = f ]; then docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" < "$root/rewrite/backend/migrations/20261203000003_v0c_academic_structure.sql" >"$work/schema.out" 2>"$work/schema.err" || { printf 'Schema rehearsal failed.\n' >&2; exit 1; }; fi
else
 target_cid=$preview_cid; target_user=sigap_rewrite_dev; target_db=sigap_rewrite_dev
 applied=$(docker exec "$target_cid" psql -X -q -A -t -U "$target_user" -d "$target_db" -c "SELECT count(*) FROM _sqlx_migrations WHERE version=20261203000003 AND success")
 [ "$applied" = 1 ] || { printf 'V0c migration is not applied.\n' >&2; exit 1; }
fi
exists=$(docker exec "$target_cid" psql -X -q -A -t -U "$target_user" -d "$target_db" -c "SELECT count(*) FROM pg_namespace WHERE nspname='legacy_v0c'")
[ "$exists" = 0 ] || { printf 'Target staging exists; import refused.\n' >&2; exit 1; }
source_cid=$(docker run -d --rm --network none --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=2g -e POSTGRES_HOST_AUTH_METHOD=trust postgres:16)
for _ in $(seq 1 60); do docker exec "$source_cid" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1 && break; sleep 1; done
docker exec "$source_cid" createdb -U postgres legacy
docker exec -i "$source_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy < "$source_path" >"$work/restore-source.out" 2>"$work/restore-source.err" || { printf 'Backup restore failed.\n' >&2; exit 1; }
docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" >"$work/stage.out" 2>"$work/stage.err" <<'SQL'
BEGIN;
CREATE SCHEMA legacy_v0c;
CREATE TABLE legacy_v0c."Dormitory"(id text PRIMARY KEY,level integer NOT NULL);
CREATE TABLE legacy_v0c."Track"(id text PRIMARY KEY,"targetDays" integer NOT NULL,level integer);
CREATE TABLE legacy_v0c."Class"(id text PRIMARY KEY,active boolean,teacher text NOT NULL,"trackId" text NOT NULL,"dormitoryId" text NOT NULL);
CREATE TABLE legacy_v0c."Subject"(id text PRIMARY KEY,name text NOT NULL,"trackId" text NOT NULL,"createdAt" timestamp NOT NULL,"updatedAt" timestamp NOT NULL);
CREATE TABLE legacy_v0c."Sks"(id text PRIMARY KEY,name text NOT NULL,"trackId" text,"passingGrade" integer,"sksKey" text,"validFrom" timestamp NOT NULL,"validTo" timestamp,"deletedAt" timestamp);
CREATE TABLE legacy_v0c."DormitoryTrack"("dormitoryId" text NOT NULL,"trackId" text NOT NULL,level integer NOT NULL,PRIMARY KEY("dormitoryId","trackId"));
COMMIT;
SQL
staging_created=1
for kind in Dormitory Track Class Subject Sks DormitoryTrack; do
 case "$kind" in
  Dormitory) columns='id,level';;
  Track) columns='id,"targetDays",level';;
  Class) columns='id,active,teacher,"trackId","dormitoryId"';;
  Subject) columns='id,name,"trackId","createdAt","updatedAt"';;
  Sks) columns='id,name,"trackId","passingGrade","sksKey","validFrom","validTo","deletedAt"';;
  DormitoryTrack) columns='"dormitoryId","trackId",level';;
 esac
 docker exec "$source_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c "COPY (SELECT $columns FROM public.\"$kind\") TO STDOUT" 2>"$work/export.err" | docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c "COPY legacy_v0c.\"$kind\" ($columns) FROM STDIN" >"$work/copy.out" 2>"$work/copy.err" || { printf 'Structure staging failed.\n' >&2; exit 1; }
done
run_import() { docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -v source_sha256="$source_sha" -U "$target_user" -d "$target_db" < "$root/rewrite/migration/v0c-structure-import.sql" >"$work/import.out" 2>"$work/import.err"; }
run_import || { printf 'Structure import rejected or failed; no partial transaction committed.\n' >&2; exit 1; }
if [ "$mode" = --test ]; then
 docker exec "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c 'CREATE TABLE v0c_test_id_snapshot AS SELECT legacy_id,id FROM academic_subjects WHERE legacy_id IS NOT NULL UNION ALL SELECT legacy_id,id FROM academic_sks_versions WHERE legacy_id IS NOT NULL' >"$work/test.out" 2>"$work/test.err"
 run_import || { printf 'Structure replay failed.\n' >&2; exit 1; }
 docker exec "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c 'CREATE TABLE v0c_test_edit AS SELECT id,target_days FROM academic_tracks WHERE legacy_id IS NOT NULL AND target_days IS NOT NULL ORDER BY id LIMIT 1; UPDATE academic_tracks t SET target_days=t.target_days+1000 FROM v0c_test_edit x WHERE x.id=t.id' >"$work/test.out" 2>"$work/test.err"
 run_import || { printf 'Structure replay after preview edit failed.\n' >&2; exit 1; }
 docker exec "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c 'SELECT 1/(CASE WHEN EXISTS(SELECT 1 FROM academic_tracks t JOIN v0c_test_edit x ON x.id=t.id WHERE t.target_days<>x.target_days+1000) THEN 0 ELSE 1 END)' >"$work/test.out" 2>"$work/test.err"

 docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" >"$work/test.out" 2>"$work/test.err" <<'SQL'
DO $$ BEGIN IF EXISTS ((SELECT legacy_id,id FROM v0c_test_id_snapshot) EXCEPT (SELECT legacy_id,id FROM academic_subjects WHERE legacy_id IS NOT NULL UNION ALL SELECT legacy_id,id FROM academic_sks_versions WHERE legacy_id IS NOT NULL)) THEN RAISE EXCEPTION 'UUID changed'; END IF; END $$;
UPDATE legacy_v0c."Track" SET "targetDays"="targetDays"+1 WHERE id=(SELECT min(id) FROM legacy_v0c."Track");
SQL
 if run_import; then printf 'Structure drift was not rejected.\n' >&2; exit 1; fi
fi
result=$(docker exec "$target_cid" psql -X -q -A -t -F '|' -U "$target_user" -d "$target_db" -c "SELECT (SELECT count(*) FROM academic_subjects WHERE legacy_id IS NOT NULL),(SELECT count(*) FROM academic_sks_versions WHERE legacy_id IS NOT NULL),(SELECT count(*) FROM academic_dormitory_tracks),(SELECT count(*) FROM academic_sks_versions WHERE legacy_id IS NOT NULL AND valid_to < valid_from),(SELECT count(*) FROM legacy_v0c.\"Class\" c LEFT JOIN legacy_v0c.\"DormitoryTrack\" dt ON dt.\"dormitoryId\"=c.\"dormitoryId\" AND dt.\"trackId\"=c.\"trackId\" WHERE dt.\"trackId\" IS NULL),(SELECT count(*) FROM (SELECT \"dormitoryId\" FROM legacy_v0c.\"DormitoryTrack\" GROUP BY \"dormitoryId\" HAVING count(*)<>count(DISTINCT level) OR min(level)<>1 OR max(level)<>count(*)) invalid_positions)")
printf 'Structure import %s: subjects|sks|dormitory_tracks|inverted_intervals|classes_without_track_link|invalid_track_orders = %s\n' "$mode" "$result"

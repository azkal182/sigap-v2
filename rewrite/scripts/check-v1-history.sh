#!/usr/bin/env bash
# Synthetic local PostgreSQL only; never connects to the preview or a dump.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd -P)
bindir=${SIGAP_TEST_PG_BINDIR:-/usr/lib/postgresql/16/bin}
work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-v1-history.XXXXXX")
cleanup() { "$bindir/pg_ctl" -D "$work/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf -- "$work"; }
trap cleanup EXIT
"$bindir/initdb" -D "$work/data" -A trust -U sigap_test --no-locale >"$work/init.log"
# Private socket and no TCP listener; the temporary directory limits access.
"$bindir/pg_ctl" -D "$work/data" -o "-h '' -k $work" -l "$work/server.log" -w start >/dev/null
export PGHOST="$work" PGUSER=sigap_test PGDATABASE=sigap_test
"$bindir/createdb" sigap_test
for migration in "$root"/backend/migrations/*.sql; do
 "$bindir/psql" -X -q -v ON_ERROR_STOP=1 -f "$migration" >"$work/migrations.log" 2>&1 || { printf 'Migration failed.\n' >&2; exit 1; }
done
"$bindir/psql" -X -q -v ON_ERROR_STOP=1 -f "$root/migration/fixtures/v1-attendance-history.sql"
run_import() { "$bindir/psql" -X -q -v ON_ERROR_STOP=1 -f "$root/migration/v1-attendance-history-import.sql" >"$work/import.log" 2>&1; }
run_permits() { "$bindir/psql" -X -q -v ON_ERROR_STOP=1 -f "$root/migration/v1-permits-import.sql" >"$work/permit.log" 2>&1; }
run_permits || { printf 'Permit import failed.\n' >&2; exit 1; }
"$bindir/psql" -X -q -v ON_ERROR_STOP=1 -c "CREATE TABLE v1_permit_uuid AS SELECT id,legacy_id FROM academic_legacy_permits; UPDATE academic_legacy_permits SET reason='synthetic edited' WHERE legacy_id='permit-1'"
run_permits || { printf 'Permit replay failed.\n' >&2; exit 1; }
"$bindir/psql" -X -q -v ON_ERROR_STOP=1 <<'SQL'
DO $$ BEGIN IF EXISTS(SELECT id,legacy_id FROM v1_permit_uuid EXCEPT SELECT id,legacy_id FROM academic_legacy_permits) OR NOT EXISTS(SELECT 1 FROM academic_legacy_permits WHERE legacy_id='permit-1' AND reason='synthetic edited') THEN RAISE EXCEPTION 'Permit replay changed target'; END IF; END $$;
UPDATE legacy_v1."Permit" SET "permitSTatus"='PERMIT' WHERE id='permit-1';
SQL
if run_permits; then printf 'Permit source drift was not rejected.\n' >&2; exit 1; fi
run_import || { printf 'Import failed.\n' >&2; exit 1; }
"$bindir/psql" -X -q -v ON_ERROR_STOP=1 -c 'CREATE TABLE v1_test_uuid AS SELECT legacy_id,id FROM academic_legacy_attendance_records'
"$bindir/psql" -X -q -v ON_ERROR_STOP=1 -c "UPDATE academic_legacy_attendance_records SET status='PERMIT',revision=1 WHERE legacy_id='absence-1'"
run_import || { printf 'Replay failed.\n' >&2; exit 1; }
"$bindir/psql" -X -q -v ON_ERROR_STOP=1 <<'SQL'
DO $$ BEGIN
 IF (SELECT count(*) FROM academic_legacy_attendance_records)<>2 OR (SELECT count(*) FROM academic_legacy_teacher_attendance_records)<>1 OR EXISTS (SELECT legacy_id,id FROM v1_test_uuid EXCEPT SELECT legacy_id,id FROM academic_legacy_attendance_records) OR NOT EXISTS(SELECT 1 FROM academic_legacy_attendance_records WHERE legacy_id='absence-1' AND status='PERMIT' AND revision=1) THEN RAISE EXCEPTION 'Count, UUID or target edit mismatch'; END IF;
END $$;
UPDATE legacy_v1."Absence" SET status='SICK' WHERE id='absence-1';
SQL
if run_import; then printf 'Source drift was not rejected.\n' >&2; exit 1; fi
"$bindir/psql" -X -q -v ON_ERROR_STOP=1 <<'SQL'
DO $$ BEGIN IF (SELECT count(*) FROM academic_legacy_attendance_records)<>2 OR (SELECT count(*) FROM academic_legacy_teacher_attendance_records)<>1 THEN RAISE EXCEPTION 'Rollback mismatch'; END IF; END $$;
UPDATE legacy_v1."Absence" SET status='PRESENT' WHERE id='absence-1';
INSERT INTO academic_migration_excluded_students(student_id,reason) VALUES ('00000000-0000-4000-8000-000000000005','NO_DORMITORY_OR_HISTORY');
SQL
if run_import; then printf 'Excluded student was not rejected.\n' >&2; exit 1; fi
"$bindir/psql" -X -q -v ON_ERROR_STOP=1 <<'SQL'
INSERT INTO academic_attendance_sessions(id,class_id,schedule_id,root_schedule_id,slot_number,attendance_date,primary_teacher_id,actual_teacher_id,submitted_by_user_id)
VALUES('00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-000000000009',1,'2020-01-01','00000000-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000001');
DO $$ BEGIN
 BEGIN
  INSERT INTO academic_attendance_sessions(id,class_id,schedule_id,root_schedule_id,slot_number,attendance_date,primary_teacher_id,actual_teacher_id,submitted_by_user_id)
  VALUES('00000000-0000-4000-8000-000000000012','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000009',1,'2020-01-01','00000000-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000001');
  RAISE EXCEPTION 'A second schedule version claimed the same occurrence';
 EXCEPTION WHEN unique_violation THEN NULL;
 END;
 BEGIN
  INSERT INTO academic_attendance_sessions(id,class_id,schedule_id,root_schedule_id,slot_number,attendance_date,primary_teacher_id,actual_teacher_id,submitted_by_user_id)
  VALUES('00000000-0000-4000-8000-000000000013','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000009',2,'2020-01-01','00000000-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000007','00000000-0000-4000-8000-000000000001');
  RAISE EXCEPTION 'A moved schedule version claimed the same occurrence';
 EXCEPTION WHEN unique_violation THEN NULL;
 END;
END $$;
SQL
printf 'V1 synthetic checks passed: duplicate history, stable UUIDs, replay, drift, rollback, exclusions and first-claim constraint.\n'

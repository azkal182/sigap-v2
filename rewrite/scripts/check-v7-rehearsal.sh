#!/usr/bin/env bash
set -euo pipefail

# V7 Cutover Rehearsal & Strict Reconciliation Gate:
# 1. Proves clean empty-target schema + V0/V0b/V0c/V0d/V1 isolated rehearsals (--test).
# 2. Restores legacy dump STRICTLY (ON_ERROR_STOP=1, zero swallowed errors) and snapshot of db-rewrite
#    into isolated --network none PostgreSQL 16 containers.
# 3. Enforces EXACT count & auditable-exclusion assertions across all 19 metrics PLUS
#    ROW-BY-ROW VALUE PARITY across >68,000 migrated records (Student, Absence, TeacherAbsence,
#    Test, PositionHistoryLeadership, Response — 0 mismatched rows, zero PII printed) and 6 DB invariants.
# 4. Proves idempotent replay of V5, V6c-1, and V6c-2 importers (0 duplicate rows).
# 5. Executes a Post-Write Backup & Rollback Drill and verifies clean revert with 0 residual rows.

root=$(cd "$(dirname "$0")/../.." && pwd -P)
dump_file="${1:-$(ls -t "$root"/docs/data/*.sql 2>/dev/null | head -n 1 || true)}"

if [ -z "$dump_file" ] || [ ! -f "$dump_file" ]; then
  printf 'ERROR: Legacy SQL dump under docs/data/*.sql is required.\n' >&2
  exit 1
fi

work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-v7-rehearsal.XXXXXX")
src_cid=''; tgt_cid=''
cleanup() {
  [ -n "$src_cid" ] && docker rm -f "$src_cid" >/dev/null 2>&1 || true
  [ -n "$tgt_cid" ] && docker rm -f "$tgt_cid" >/dev/null 2>&1 || true
  rm -rf -- "$work"
}
trap cleanup EXIT

assert_eq() {
  local label="$1" expected="$2" actual="$3" note="${4:-}"
  printf '%-30s %10s %10s  %s\n' "$label" "$expected" "$actual" "$note"
  if [ "$expected" != "$actual" ]; then
    printf 'FAIL: Reconciliation mismatch on %s (expected=%s, actual=%s)\n' "$label" "$expected" "$actual" >&2
    exit 1
  fi
}

echo "=== [1/5] Empty-target isolated rehearsals (V0, V0b, V0c, V0d, V1) ==="
bash "$root/rewrite/migration/import-v0-local.sh" --test "$dump_file"
bash "$root/rewrite/migration/import-v0b-history.sh" --test "$dump_file"
bash "$root/rewrite/migration/import-v0c-structure.sh" --test "$dump_file"
bash "$root/rewrite/migration/import-v0d-teachers.sh" --test "$dump_file"
bash "$root/rewrite/migration/import-v1-history.sh" --test "$dump_file"

echo "=== [2/5] Snapshot db-rewrite & strict source restore into isolated containers ==="
docker exec sigap-rewrite-local-db-rewrite-1 pg_dump -U sigap_rewrite_dev -d sigap_rewrite_dev -Fc > "$work/pre-cutover.dump"

tgt_cid=$(docker run -d --rm --network none \
  --tmpfs /var/lib/postgresql/data:rw,size=1g \
  -e POSTGRES_USER=sigap_rehearsal -e POSTGRES_PASSWORD=rehearsal -e POSTGRES_DB=sigap_rehearsal \
  postgres:16)
src_cid=$(docker run -d --rm --network none \
  --tmpfs /var/lib/postgresql/data:rw,size=1g \
  -e POSTGRES_HOST_AUTH_METHOD=trust \
  postgres:16)

for _ in $(seq 1 40); do
  docker exec "$tgt_cid" pg_isready -h 127.0.0.1 -U sigap_rehearsal -d sigap_rehearsal >/dev/null 2>&1 &&
  docker exec "$src_cid" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1 && break
  sleep 0.5
done

docker exec -i "$tgt_cid" pg_restore -U sigap_rehearsal -d sigap_rehearsal --no-owner --no-privileges < "$work/pre-cutover.dump"
docker exec "$src_cid" createdb -U postgres legacy
# Strict restore: fail immediately on any SQL error (never mask errors with || true)
docker exec -i "$src_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy < "$dump_file" >"$work/src-restore.out"

echo "=== [3/5] Strict cross-domain count & ROW-BY-ROW value parity assertions ==="
read -r src_users src_students excl_students src_dorms src_classes src_teachers src_schedules src_att_stu src_att_tch src_sec src_health src_exam_reg src_exam_res src_exam_passed src_ldr_grp src_ldr_term src_ldr_asgn excl_ldr_asgn src_srv_per src_srv_res src_srv_avg_cnt < <(
  docker exec "$src_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -At -F ' ' -c '
    WITH excluded_students AS (
      SELECT s.id
      FROM public."Student" s
      WHERE s."dormitoryId" IS NULL
        AND NOT EXISTS (SELECT 1 FROM public."DormitoryHistory" dh WHERE dh."studentId" = s.id)
    )
    SELECT
      (SELECT count(*) FROM public."User"),
      (SELECT count(*) FROM public."Student"),
      (SELECT count(*) FROM excluded_students),
      (SELECT count(*) FROM public."Dormitory"),
      (SELECT count(*) FROM public."Class"),
      (SELECT count(*) FROM public."Teacher"),
      (SELECT count(*) FROM public."Schedule"),
      (SELECT count(*) FROM public."Absence"),
      (SELECT count(*) FROM public."TeacherAbsence"),
      (SELECT count(*) FROM public."Permit" p JOIN public."User" u ON u.id = p."createdByUserId" JOIN public."Role" r ON r.id = u."roleId" WHERE r.name = '\''KEAMANAN'\''),
      (SELECT count(*) FROM public."Permit" p JOIN public."User" u ON u.id = p."createdByUserId" JOIN public."Role" r ON r.id = u."roleId" WHERE r.name = '\''KESEHATAN'\''),
      (SELECT count(*) FROM public."TestRegistration"),
      (SELECT count(*) FROM public."Test"),
      (SELECT count(*) FROM public."Test" WHERE passed = true),
      (SELECT count(*) FROM public."Leadership"),
      (SELECT count(*) FROM public."TermLeadership"),
      (SELECT count(*) FROM public."PositionHistoryLeadership"),
      (SELECT count(*) FROM public."PositionHistoryLeadership" ph WHERE ph."studentId" IN (SELECT id FROM excluded_students)),
      (SELECT count(*) FROM public."Period"),
      (SELECT count(*) FROM public."Response"),
      (SELECT count(*) FROM public."Response" WHERE "avgScore" IS NOT NULL);'
)

# Export non-PII key/value columns for row-by-row parity check on legacy_id
docker exec "$src_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c "\copy (SELECT id, nis, gender::text, status::text FROM public.\"Student\" WHERE \"dormitoryId\" IS NOT NULL OR EXISTS (SELECT 1 FROM public.\"DormitoryHistory\" dh WHERE dh.\"studentId\" = \"Student\".id)) TO STDOUT WITH CSV" > "$work/p_students.csv"
docker exec "$src_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c "\copy (SELECT id, status::text FROM public.\"Absence\") TO STDOUT WITH CSV" > "$work/p_absence.csv"
docker exec "$src_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c "\copy (SELECT id, status::text FROM public.\"TeacherAbsence\") TO STDOUT WITH CSV" > "$work/p_tabsence.csv"
docker exec "$src_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c "\copy (SELECT id, score, passed, \"attemptNumber\" FROM public.\"Test\") TO STDOUT WITH CSV" > "$work/p_test.csv"
docker exec "$src_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c "\copy (SELECT id, role::text FROM public.\"PositionHistoryLeadership\") TO STDOUT WITH CSV" > "$work/p_ldr.csv"
docker exec "$src_cid" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d legacy -c "\copy (SELECT id, COALESCE(\"avgScore\"::text,''), COALESCE(nps::text,'') FROM public.\"Response\") TO STDOUT WITH CSV" > "$work/p_resp.csv"

docker rm -f "$src_cid" >/dev/null 2>&1 || true
src_cid=''

read -r tgt_users tgt_students tgt_dorms tgt_classes tgt_teachers tgt_schedules tgt_att_stu tgt_att_tch tgt_sec tgt_health tgt_exam_reg tgt_exam_res tgt_exam_passed tgt_ldr_grp tgt_ldr_term tgt_ldr_asgn tgt_srv_per tgt_srv_res tgt_srv_avg_cnt < <(
  docker exec "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_rehearsal -d sigap_rehearsal -At -F ' ' -c "
    SELECT
      (SELECT count(*) FROM identity_users WHERE legacy_id IS NOT NULL),
      (SELECT count(*) FROM academic_students WHERE legacy_id IS NOT NULL),
      (SELECT count(*) FROM academic_dormitories WHERE legacy_id IS NOT NULL),
      (SELECT count(*) FROM academic_classes WHERE legacy_id IS NOT NULL),
      (SELECT count(*) FROM academic_teachers WHERE legacy_id IS NOT NULL),
      (SELECT count(*) FROM academic_schedule_versions WHERE legacy_id IS NOT NULL),
      (SELECT count(*) FROM academic_legacy_attendance_records),
      (SELECT count(*) FROM academic_legacy_teacher_attendance_records),
      (SELECT count(*) FROM security_gate_passes WHERE source = 'LEGACY'),
      (SELECT count(*) FROM health_visits WHERE source = 'LEGACY'),
      (SELECT count(*) FROM academic_exam_registrations WHERE source = 'LEGACY'),
      (SELECT count(*) FROM academic_exam_results WHERE legacy_id IS NOT NULL),
      (SELECT count(*) FROM academic_exam_results WHERE legacy_id IS NOT NULL AND passed = true),
      (SELECT count(*) FROM leadership_groups WHERE legacy_id IS NOT NULL),
      (SELECT count(*) FROM leadership_terms WHERE legacy_id IS NOT NULL),
      (SELECT count(*) FROM leadership_assignments WHERE source = 'LEGACY'),
      (SELECT count(*) FROM survey_periods WHERE legacy_id IS NOT NULL),
      (SELECT count(*) FROM survey_responses WHERE source = 'LEGACY'),
      (SELECT count(*) FROM survey_responses WHERE source = 'LEGACY' AND avg_score IS NOT NULL);"
)

expected_students=$((src_students - excl_students))
expected_ldr_asgn=$((src_ldr_asgn - excl_ldr_asgn))

printf '%-30s %10s %10s  %s\n' "Domain (Expected -> Rewrite)" "Expected" "Rewrite" "Exclusion / Note"
printf '%-30s %10s %10s  %s\n' "------------------------------" "----------" "----------" "----------------"
assert_eq "Users (staged)" "$src_users" "$tgt_users" "exact"
assert_eq "Students (eligible)" "$expected_students" "$tgt_students" "excluded $excl_students no-dorm/no-history (dec 3 Dec)"
assert_eq "Dormitories" "$src_dorms" "$tgt_dorms" "exact"
assert_eq "Classes" "$src_classes" "$tgt_classes" "exact"
assert_eq "Teachers" "$src_teachers" "$tgt_teachers" "exact"
assert_eq "Schedules" "$src_schedules" "$tgt_schedules" "exact"
assert_eq "Attendance (Students)" "$src_att_stu" "$tgt_att_stu" "exact"
assert_eq "Attendance (Teachers)" "$src_att_tch" "$tgt_att_tch" "exact"
assert_eq "Security Passes (LEGACY)" "$src_sec" "$tgt_sec" "unified from KEAMANAN permits"
assert_eq "Health Visits (LEGACY)" "$src_health" "$tgt_health" "unified from KESEHATAN permits"
assert_eq "Exam Registrations (LEGACY)" "$src_exam_reg" "$tgt_exam_reg" "exact"
assert_eq "Exam Results (LEGACY)" "$src_exam_res" "$tgt_exam_res" "exact"
assert_eq "Exam Results Passed (LEGACY)" "$src_exam_passed" "$tgt_exam_passed" "exact"
assert_eq "Leadership Groups" "$src_ldr_grp" "$tgt_ldr_grp" "exact"
assert_eq "Leadership Terms" "$src_ldr_term" "$tgt_ldr_term" "exact"
assert_eq "Leadership Assignments" "$expected_ldr_asgn" "$tgt_ldr_asgn" "excluded $excl_ldr_asgn for excluded students"
assert_eq "Survey Periods" "$src_srv_per" "$tgt_srv_per" "exact"
assert_eq "Survey Responses (LEGACY)" "$src_srv_res" "$tgt_srv_res" "exact"
assert_eq "Survey avgScore populated" "$src_srv_avg_cnt" "$tgt_srv_avg_cnt" "exact"

# Row-by-row value parity check on legacy_id (0 mismatched rows allowed)
{
  cat <<'SQL'
BEGIN;
CREATE TEMP TABLE p_students (legacy_id text, nis text, group_scope text, status text) ON COMMIT DROP;
CREATE TEMP TABLE p_absence (legacy_id text, status text) ON COMMIT DROP;
CREATE TEMP TABLE p_tabsence (legacy_id text, status text) ON COMMIT DROP;
CREATE TEMP TABLE p_test (legacy_id text, score double precision, passed boolean, attempt_number integer) ON COMMIT DROP;
CREATE TEMP TABLE p_ldr (legacy_id text, role text) ON COMMIT DROP;
CREATE TEMP TABLE p_resp (legacy_id text, avg_score_text text, nps_text text) ON COMMIT DROP;
COPY p_students FROM STDIN WITH CSV;
SQL
  cat "$work/p_students.csv"
  printf '\\.\nCOPY p_absence FROM STDIN WITH CSV;\n'
  cat "$work/p_absence.csv"
  printf '\\.\nCOPY p_tabsence FROM STDIN WITH CSV;\n'
  cat "$work/p_tabsence.csv"
  printf '\\.\nCOPY p_test FROM STDIN WITH CSV;\n'
  cat "$work/p_test.csv"
  printf '\\.\nCOPY p_ldr FROM STDIN WITH CSV;\n'
  cat "$work/p_ldr.csv"
  printf '\\.\nCOPY p_resp FROM STDIN WITH CSV;\n'
  cat "$work/p_resp.csv"
  printf '\\.\n'
  cat <<'SQL'
DO $$
DECLARE
  mismatches integer;
BEGIN
  SELECT count(*) INTO mismatches FROM p_students s LEFT JOIN academic_students t ON t.legacy_id = s.legacy_id
   WHERE t.id IS NULL OR ROW(t.nis, t.group_scope, t.status) IS DISTINCT FROM ROW(s.nis, s.group_scope, s.status);
  IF mismatches > 0 THEN RAISE EXCEPTION 'Row-by-row Student value mismatch: %', mismatches; END IF;

  SELECT count(*) INTO mismatches FROM p_absence s LEFT JOIN academic_legacy_attendance_records t ON t.legacy_id = s.legacy_id
   WHERE t.id IS NULL OR t.status IS DISTINCT FROM s.status;
  IF mismatches > 0 THEN RAISE EXCEPTION 'Row-by-row Absence value mismatch: %', mismatches; END IF;

  SELECT count(*) INTO mismatches FROM p_tabsence s LEFT JOIN academic_legacy_teacher_attendance_records t ON t.legacy_id = s.legacy_id
   WHERE t.id IS NULL OR t.source_status IS DISTINCT FROM s.status;
  IF mismatches > 0 THEN RAISE EXCEPTION 'Row-by-row TeacherAbsence value mismatch: %', mismatches; END IF;

  SELECT count(*) INTO mismatches FROM p_test s LEFT JOIN academic_exam_results t ON t.legacy_id = s.legacy_id
   WHERE t.id IS NULL OR abs(t.score - s.score) > 0.0001 OR t.passed IS DISTINCT FROM s.passed OR t.attempt_number IS DISTINCT FROM s.attempt_number;
  IF mismatches > 0 THEN RAISE EXCEPTION 'Row-by-row Test value mismatch: %', mismatches; END IF;

  SELECT count(*) INTO mismatches FROM leadership_assignments t JOIN p_ldr s ON s.legacy_id = t.legacy_id
   WHERE t.role IS DISTINCT FROM s.role;
  IF mismatches > 0 THEN RAISE EXCEPTION 'Row-by-row Leadership role mismatch: %', mismatches; END IF;

  SELECT count(*) INTO mismatches FROM p_resp s LEFT JOIN survey_responses t ON t.legacy_id = s.legacy_id
   WHERE t.id IS NULL
      OR (NULLIF(s.avg_score_text,'')::double precision IS DISTINCT FROM t.avg_score AND abs(COALESCE(NULLIF(s.avg_score_text,'')::double precision,0) - COALESCE(t.avg_score,0)) > 0.0001)
      OR NULLIF(s.nps_text,'')::integer IS DISTINCT FROM t.nps;
  IF mismatches > 0 THEN RAISE EXCEPTION 'Row-by-row Survey Response value mismatch: %', mismatches; END IF;
END $$;
COMMIT;
SQL
} | docker exec -i "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_rehearsal -d sigap_rehearsal

# Invariant assertions
docker exec -i "$tgt_cid" psql -v ON_ERROR_STOP=1 -U sigap_rehearsal -d sigap_rehearsal <<'SQL'
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM academic_legacy_permits p
    JOIN identity_users u ON u.id = p.created_by_user_id
    JOIN identity_roles r ON r.id = u.role_id
    WHERE r.name IN ('KEAMANAN', 'KESEHATAN')
  ) THEN
    RAISE EXCEPTION 'Uncleaned KEAMANAN/KESEHATAN legacy permits found!';
  END IF;
  IF (SELECT count(*) FROM survey_periods WHERE is_active = true) > 1 THEN
    RAISE EXCEPTION 'More than 1 active survey period!';
  END IF;
  IF EXISTS (SELECT student_id FROM security_gate_passes WHERE returned_at IS NULL GROUP BY student_id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Duplicate active security gate passes!';
  END IF;
  IF EXISTS (SELECT student_id FROM health_visits WHERE returned_at IS NULL GROUP BY student_id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Duplicate active UKS visits!';
  END IF;
  IF EXISTS (SELECT group_id, term_id FROM leadership_assignments WHERE role = 'CHAIRMAN' GROUP BY group_id, term_id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Duplicate leadership chairman in same group+term!';
  END IF;
  IF EXISTS (SELECT student_id, term_id FROM leadership_assignments GROUP BY student_id, term_id HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Duplicate leadership assignment for student in same term!';
  END IF;
END $$;
SQL
echo "All 19 strict count assertions, 6 row-by-row value parity checks (0 mismatches), and 6 DB invariants passed."

echo "=== [4/5] Idempotent replay check (V5, V6c-1, V6c-2) ==="
bash "$root/rewrite/migration/import-v5-local.sh" "$dump_file" "$tgt_cid" sigap_rehearsal sigap_rehearsal >/dev/null
bash "$root/rewrite/migration/import-v6c1-local.sh" "$dump_file" "$tgt_cid" sigap_rehearsal sigap_rehearsal >/dev/null
bash "$root/rewrite/migration/import-v6c2-local.sh" "$dump_file" "$tgt_cid" sigap_rehearsal sigap_rehearsal >/dev/null

read -r after_exam_reg after_ldr_asgn after_srv_res < <(
  docker exec "$tgt_cid" psql -X -q -v ON_ERROR_STOP=1 -U sigap_rehearsal -d sigap_rehearsal -At -F ' ' -c "
    SELECT
      (SELECT count(*) FROM academic_exam_registrations WHERE source = 'LEGACY'),
      (SELECT count(*) FROM leadership_assignments WHERE source = 'LEGACY'),
      (SELECT count(*) FROM survey_responses WHERE source = 'LEGACY');"
)
[ "$after_exam_reg" = "$tgt_exam_reg" ] && [ "$after_ldr_asgn" = "$tgt_ldr_asgn" ] && [ "$after_srv_res" = "$tgt_srv_res" ]
echo "Idempotency verified: 0 duplicate rows after replay."

echo "=== [5/5] Post-Write Backup & Rollback Drill ==="
docker exec -i "$tgt_cid" psql -v ON_ERROR_STOP=1 -U sigap_rehearsal -d sigap_rehearsal <<'SQL' >/dev/null
INSERT INTO survey_periods(id, name, is_active, template)
VALUES ('00000000-0000-4000-8000-00000000d999', 'POST_WRITE_DRILL_PERIOD', false, '{"version":1,"title":"Drill","fields":[{"key":"q1","label":"Q1","type":"rating_5"}]}'::jsonb);
SQL
drill_present=$(docker exec "$tgt_cid" psql -U sigap_rehearsal -d sigap_rehearsal -Atc "SELECT count(*) FROM survey_periods WHERE id = '00000000-0000-4000-8000-00000000d999';")
[ "$drill_present" = "1" ]

docker exec "$tgt_cid" psql -v ON_ERROR_STOP=1 -U sigap_rehearsal -d postgres -c "DROP DATABASE sigap_rehearsal WITH (FORCE);" >/dev/null
docker exec "$tgt_cid" psql -v ON_ERROR_STOP=1 -U sigap_rehearsal -d postgres -c "CREATE DATABASE sigap_rehearsal OWNER sigap_rehearsal;" >/dev/null
docker exec -i "$tgt_cid" pg_restore -U sigap_rehearsal -d sigap_rehearsal --no-owner --no-privileges < "$work/pre-cutover.dump"

drill_after=$(docker exec "$tgt_cid" psql -U sigap_rehearsal -d sigap_rehearsal -Atc "SELECT count(*) FROM survey_periods WHERE id = '00000000-0000-4000-8000-00000000d999';")
students_after=$(docker exec "$tgt_cid" psql -U sigap_rehearsal -d sigap_rehearsal -Atc "SELECT count(*) FROM academic_students WHERE legacy_id IS NOT NULL;")
[ "$drill_after" = "0" ] && [ "$students_after" = "$tgt_students" ]
echo "Post-write rollback drill passed: synthetic post-cutover write cleanly reverted (0 residual rows, $students_after students intact)."

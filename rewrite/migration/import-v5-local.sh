#!/usr/bin/env bash
set -euo pipefail

# Safely migrate legacy TestRegistration (151 rows) and Test (150 rows) from a
# verified backup SQL dump into a target rewrite PostgreSQL container.
# Preserves existing UUIDs, legacy_id, attempt_number, score, passed, and
# passing_grade_snapshot. Idempotent via ON CONFLICT (legacy_id) DO NOTHING.

dump_file="${1:-}"
target_cid="${2:-}"
target_user="${3:-sigap_rewrite_dev}"
target_db="${4:-sigap_rewrite_dev}"

if [ -z "$dump_file" ] || [ -z "$target_cid" ] || [ ! -f "$dump_file" ]; then
  printf 'Usage: %s <legacy-dump.sql> <target-pg-container> [pg-user] [pg-db]\n' "$0" >&2
  exit 1
fi

work=$(mktemp -d)
src_cid=""
trap '
  [ -n "$src_cid" ] && docker rm -f "$src_cid" >/dev/null 2>&1 || true
  rm -rf "$work"
' EXIT

src_cid=$(docker run -d --rm --network none \
  -e POSTGRES_USER=legacy_src -e POSTGRES_PASSWORD=legacy_src -e POSTGRES_DB=legacy_src \
  --tmpfs /var/lib/postgresql/data:rw,size=512m \
  postgres:16)

for _ in $(seq 1 40); do
  docker exec "$src_cid" psql -U legacy_src -d legacy_src -Atc "SELECT 1;" >/dev/null 2>&1 && break
  sleep 0.5
done

docker exec -i "$src_cid" psql -q -U legacy_src -d legacy_src < "$dump_file" >/dev/null 2>&1 || true

# Export only TestRegistration and Test as CSV to temporary workspace
docker exec "$src_cid" psql -v ON_ERROR_STOP=1 -U legacy_src -d legacy_src -c "\copy (SELECT id, \"studentId\", \"sksId\", to_char(\"scheduledAt\", 'YYYY-MM-DD HH24:MI:SS.US'), status, to_char(\"createdAt\", 'YYYY-MM-DD HH24:MI:SS.US') FROM \"TestRegistration\" ORDER BY id) TO STDOUT WITH CSV" > "$work/test_registrations.csv"
docker exec "$src_cid" psql -v ON_ERROR_STOP=1 -U legacy_src -d legacy_src -c "\copy (SELECT id, \"registrationId\", score, passed, \"attemptNumber\", to_char(\"createdAt\", 'YYYY-MM-DD HH24:MI:SS.US') FROM \"Test\" ORDER BY id) TO STDOUT WITH CSV" > "$work/tests.csv"

docker rm -f "$src_cid" >/dev/null 2>&1 || true
src_cid=""

# Load into staging temp tables inside a single atomic transaction on target DB
{
  cat <<'SQL'
BEGIN;
CREATE TEMP TABLE stg_legacy_test_reg (
  legacy_id text NOT NULL,
  student_legacy_id text NOT NULL,
  sks_legacy_id text NOT NULL,
  scheduled_at_text text,
  status text NOT NULL,
  created_at_text text NOT NULL
) ON COMMIT DROP;

CREATE TEMP TABLE stg_legacy_test (
  legacy_id text NOT NULL,
  reg_legacy_id text NOT NULL,
  score double precision NOT NULL,
  passed boolean NOT NULL,
  attempt_number integer NOT NULL,
  created_at_text text NOT NULL
) ON COMMIT DROP;

COPY stg_legacy_test_reg FROM STDIN WITH CSV;
SQL
  cat "$work/test_registrations.csv"
  printf '\\.\n'
  printf 'COPY stg_legacy_test FROM STDIN WITH CSV;\n'
  cat "$work/tests.csv"
  printf '\\.\n'
  cat <<'SQL'
INSERT INTO academic_exam_registrations (
  id, legacy_id, student_id, dormitory_id, group_scope, sks_version_id,
  scheduled_at, scheduled_date, status, revision, source, created_by_user_id,
  created_at, updated_at
)
SELECT
  md5('sigap-v5-reg:' || r.legacy_id)::uuid,
  r.legacy_id,
  s.id,
  d.id,
  d.group_scope,
  sv.id,
  CASE WHEN NULLIF(r.scheduled_at_text, '') IS NULL THEN NULL ELSE (r.scheduled_at_text::timestamp AT TIME ZONE 'UTC') END,
  CASE WHEN NULLIF(r.scheduled_at_text, '') IS NULL THEN NULL ELSE ((r.scheduled_at_text::timestamp AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Jakarta')::date END,
  r.status,
  0,
  'LEGACY',
  NULL,
  (r.created_at_text::timestamp AT TIME ZONE 'UTC'),
  (r.created_at_text::timestamp AT TIME ZONE 'UTC')
FROM stg_legacy_test_reg r
JOIN academic_students s ON s.legacy_id = r.student_legacy_id
JOIN academic_sks_versions sv ON sv.legacy_id = r.sks_legacy_id
JOIN academic_dormitories d ON d.id = COALESCE(
  s.dormitory_id,
  (
    SELECT h.dormitory_id
    FROM academic_student_dormitory_history h
    WHERE h.student_id = s.id
    ORDER BY h.start_at DESC NULLS LAST, h.id DESC
    LIMIT 1
  )
)
ON CONFLICT (legacy_id) DO NOTHING;

INSERT INTO academic_exam_results (
  id, legacy_id, registration_id, score, passing_grade_snapshot, passed,
  attempt_number, revision, graded_by_user_id, graded_at, updated_at
)
SELECT
  md5('sigap-v5-test:' || t.legacy_id)::uuid,
  t.legacy_id,
  reg.id,
  t.score,
  COALESCE(sv.passing_grade, 0),
  t.passed,
  t.attempt_number,
  0,
  NULL,
  (t.created_at_text::timestamp AT TIME ZONE 'UTC'),
  (t.created_at_text::timestamp AT TIME ZONE 'UTC')
FROM stg_legacy_test t
JOIN academic_exam_registrations reg ON reg.legacy_id = t.reg_legacy_id
JOIN academic_sks_versions sv ON sv.id = reg.sks_version_id
ON CONFLICT (legacy_id) DO NOTHING;

COMMIT;
SQL
} | docker exec -i "$target_cid" psql -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db"

docker exec "$target_cid" psql -U "$target_user" -d "$target_db" -c "
SELECT
  (SELECT COUNT(*) FROM academic_exam_registrations WHERE source = 'LEGACY') AS legacy_registrations,
  (SELECT COUNT(*) FROM academic_exam_registrations WHERE source = 'LEGACY' AND status = 'PENDING') AS legacy_pending,
  (SELECT COUNT(*) FROM academic_exam_registrations WHERE source = 'LEGACY' AND status = 'COMPLETED') AS legacy_completed,
  (SELECT COUNT(*) FROM academic_exam_results WHERE legacy_id IS NOT NULL) AS legacy_results,
  (SELECT COUNT(*) FROM academic_exam_results WHERE legacy_id IS NOT NULL AND passed = true) AS legacy_passed,
  (SELECT COUNT(*) FROM academic_exam_results WHERE legacy_id IS NOT NULL AND passed = false) AS legacy_failed;
"

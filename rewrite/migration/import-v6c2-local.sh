#!/usr/bin/env bash
set -euo pipefail

# Safely migrate legacy Period (3 rows) and Response (86 rows) from a verified
# backup SQL dump into a target rewrite PostgreSQL container.
# Preserves legacy CUIDs as legacy_id, original template JSON, answers JSON,
# historical avgScore and nps, and is idempotent via ON CONFLICT (legacy_id) DO NOTHING.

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

docker exec "$src_cid" psql -v ON_ERROR_STOP=1 -U legacy_src -d legacy_src -c "\copy (SELECT id, name, COALESCE(to_char(\"startsAt\", 'YYYY-MM-DD HH24:MI:SS.US'), ''), COALESCE(to_char(\"endsAt\", 'YYYY-MM-DD HH24:MI:SS.US'), ''), \"isActive\", template::text, to_char(\"createdAt\", 'YYYY-MM-DD HH24:MI:SS.US'), to_char(\"updatedAt\", 'YYYY-MM-DD HH24:MI:SS.US') FROM \"Period\" ORDER BY id) TO STDOUT WITH CSV" > "$work/periods.csv"
docker exec "$src_cid" psql -v ON_ERROR_STOP=1 -U legacy_src -d legacy_src -c "\copy (SELECT id, \"periodId\", \"studentId\", answers::text, COALESCE(\"avgScore\"::text, ''), COALESCE(nps::text, ''), to_char(\"createdAt\", 'YYYY-MM-DD HH24:MI:SS.US'), to_char(\"updatedAt\", 'YYYY-MM-DD HH24:MI:SS.US') FROM \"Response\" WHERE \"studentId\" IS NOT NULL ORDER BY id) TO STDOUT WITH CSV" > "$work/responses.csv"

docker rm -f "$src_cid" >/dev/null 2>&1 || true
src_cid=""

{
  cat <<'SQL'
BEGIN;
CREATE TEMP TABLE stg_legacy_survey_period (
  legacy_id text NOT NULL,
  name text NOT NULL,
  starts_at_text text,
  ends_at_text text,
  is_active boolean NOT NULL,
  template_json text NOT NULL,
  created_at_text text NOT NULL,
  updated_at_text text NOT NULL
) ON COMMIT DROP;

CREATE TEMP TABLE stg_legacy_survey_response (
  legacy_id text NOT NULL,
  period_legacy_id text NOT NULL,
  student_legacy_id text NOT NULL,
  answers_json text NOT NULL,
  avg_score_text text,
  nps_text text,
  created_at_text text NOT NULL,
  updated_at_text text NOT NULL
) ON COMMIT DROP;

COPY stg_legacy_survey_period FROM STDIN WITH CSV;
SQL
  cat "$work/periods.csv"
  printf '\\.\n'
  printf 'COPY stg_legacy_survey_response FROM STDIN WITH CSV;\n'
  cat "$work/responses.csv"
  printf '\\.\n'
  cat <<'SQL'
-- If an operational active period already exists, import legacy periods inactive
-- so we never violate survey_periods_one_active_uidx.
WITH existing_active AS (
  SELECT EXISTS(SELECT 1 FROM survey_periods WHERE is_active = true) AS has_active
),
ranked_periods AS (
  SELECT p.*,
         row_number() OVER (PARTITION BY p.is_active ORDER BY p.created_at_text DESC) AS rn
  FROM stg_legacy_survey_period p
)
INSERT INTO survey_periods (
  id, legacy_id, name, starts_at, ends_at, is_active, template, created_by_user_id, created_at, updated_at
)
SELECT
  md5('sigap-v6c2-period:' || p.legacy_id)::uuid,
  p.legacy_id,
  btrim(p.name),
  CASE WHEN NULLIF(p.starts_at_text, '') IS NULL THEN NULL ELSE (p.starts_at_text::timestamp AT TIME ZONE 'UTC') END,
  CASE WHEN NULLIF(p.ends_at_text, '') IS NULL THEN NULL ELSE (p.ends_at_text::timestamp AT TIME ZONE 'UTC') END,
  CASE WHEN (SELECT has_active FROM existing_active) THEN false ELSE (p.is_active AND p.rn = 1) END,
  p.template_json::jsonb,
  NULL,
  (p.created_at_text::timestamp AT TIME ZONE 'UTC'),
  (p.updated_at_text::timestamp AT TIME ZONE 'UTC')
FROM ranked_periods p
ON CONFLICT (legacy_id) DO NOTHING;

INSERT INTO survey_responses (
  id, legacy_id, period_id, student_id, answers, avg_score, nps, source, created_at, updated_at
)
SELECT
  md5('sigap-v6c2-response:' || r.legacy_id)::uuid,
  r.legacy_id,
  p.id,
  s.id,
  r.answers_json::jsonb,
  NULLIF(r.avg_score_text, '')::double precision,
  NULLIF(r.nps_text, '')::integer,
  'LEGACY',
  (r.created_at_text::timestamp AT TIME ZONE 'UTC'),
  (r.updated_at_text::timestamp AT TIME ZONE 'UTC')
FROM stg_legacy_survey_response r
JOIN survey_periods p ON p.legacy_id = r.period_legacy_id
JOIN academic_students s ON s.legacy_id = r.student_legacy_id
WHERE NOT EXISTS (
  SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = s.id
)
ON CONFLICT (legacy_id) DO NOTHING;

COMMIT;
SELECT
  (SELECT count(*) FROM survey_periods WHERE legacy_id IS NOT NULL) AS legacy_periods,
  (SELECT count(*) FROM survey_periods WHERE is_active = true) AS active_periods,
  (SELECT count(*) FROM survey_responses WHERE source = 'LEGACY') AS legacy_responses;
SQL
} | docker exec -i "$target_cid" psql -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db"

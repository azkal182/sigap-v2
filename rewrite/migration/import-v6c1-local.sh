#!/usr/bin/env bash
set -euo pipefail

# Safely migrate legacy Leadership (33 rows), TermLeadership (2 rows), and
# PositionHistoryLeadership (267 rows) from a verified backup SQL dump into a
# target rewrite PostgreSQL container.
# Preserves existing student UUIDs, legacy_id references, and is idempotent via
# ON CONFLICT (legacy_id) DO NOTHING.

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

docker exec "$src_cid" psql -v ON_ERROR_STOP=1 -U legacy_src -d legacy_src -c "\copy (SELECT id, name, COALESCE(description, '') FROM \"Leadership\" ORDER BY id) TO STDOUT WITH CSV" > "$work/leadership_groups.csv"
docker exec "$src_cid" psql -v ON_ERROR_STOP=1 -U legacy_src -d legacy_src -c "\copy (SELECT id, name, to_char(\"startDate\", 'YYYY-MM-DD'), to_char(\"endDate\", 'YYYY-MM-DD') FROM \"TermLeadership\" ORDER BY id) TO STDOUT WITH CSV" > "$work/leadership_terms.csv"
docker exec "$src_cid" psql -v ON_ERROR_STOP=1 -U legacy_src -d legacy_src -c "\copy (SELECT id, \"leadershipId\", \"termLeadershipId\", \"studentId\", role::text, COALESCE(notes, ''), to_char(\"createdAt\", 'YYYY-MM-DD HH24:MI:SS.US') FROM \"PositionHistoryLeadership\" ORDER BY id) TO STDOUT WITH CSV" > "$work/leadership_assignments.csv"

docker rm -f "$src_cid" >/dev/null 2>&1 || true
src_cid=""

{
  cat <<'SQL'
BEGIN;
CREATE TEMP TABLE stg_legacy_leadership_group (
  legacy_id text NOT NULL,
  name text NOT NULL,
  description text
) ON COMMIT DROP;

CREATE TEMP TABLE stg_legacy_leadership_term (
  legacy_id text NOT NULL,
  name text NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL
) ON COMMIT DROP;

CREATE TEMP TABLE stg_legacy_leadership_assignment (
  legacy_id text NOT NULL,
  group_legacy_id text NOT NULL,
  term_legacy_id text NOT NULL,
  student_legacy_id text NOT NULL,
  role text NOT NULL,
  notes text,
  created_at_text text NOT NULL
) ON COMMIT DROP;

COPY stg_legacy_leadership_group FROM STDIN WITH CSV;
SQL
  cat "$work/leadership_groups.csv"
  printf '\\.\n'
  printf 'COPY stg_legacy_leadership_term FROM STDIN WITH CSV;\n'
  cat "$work/leadership_terms.csv"
  printf '\\.\n'
  printf 'COPY stg_legacy_leadership_assignment FROM STDIN WITH CSV;\n'
  cat "$work/leadership_assignments.csv"
  printf '\\.\n'
  cat <<'SQL'
INSERT INTO leadership_groups (id, legacy_id, name, description)
SELECT
  md5('sigap-v6c1-group:' || g.legacy_id)::uuid,
  g.legacy_id,
  btrim(g.name),
  NULLIF(btrim(g.description), '')
FROM stg_legacy_leadership_group g
ON CONFLICT (legacy_id) DO NOTHING;

INSERT INTO leadership_terms (id, legacy_id, name, start_date, end_date)
SELECT
  md5('sigap-v6c1-term:' || t.legacy_id)::uuid,
  t.legacy_id,
  btrim(t.name),
  t.start_date,
  t.end_date
FROM stg_legacy_leadership_term t
ON CONFLICT (legacy_id) DO NOTHING;

INSERT INTO leadership_assignments (
  id, legacy_id, group_id, term_id, student_id, role, notes, source, assigned_by_user_id, created_at, updated_at
)
SELECT
  md5('sigap-v6c1-assignment:' || a.legacy_id)::uuid,
  a.legacy_id,
  g.id,
  t.id,
  s.id,
  a.role,
  NULLIF(btrim(a.notes), ''),
  'LEGACY',
  NULL,
  (a.created_at_text::timestamp AT TIME ZONE 'UTC'),
  (a.created_at_text::timestamp AT TIME ZONE 'UTC')
FROM stg_legacy_leadership_assignment a
JOIN leadership_groups g ON g.legacy_id = a.group_legacy_id
JOIN leadership_terms t ON t.legacy_id = a.term_legacy_id
JOIN academic_students s ON s.legacy_id = a.student_legacy_id
WHERE NOT EXISTS (
  SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = s.id
)
ON CONFLICT (legacy_id) DO NOTHING;

COMMIT;
SELECT
  (SELECT count(*) FROM leadership_groups WHERE legacy_id IS NOT NULL) AS legacy_groups,
  (SELECT count(*) FROM leadership_terms WHERE legacy_id IS NOT NULL) AS legacy_terms,
  (SELECT count(*) FROM leadership_assignments WHERE source = 'LEGACY') AS legacy_assignments,
  (SELECT count(*) FROM leadership_assignments WHERE source = 'LEGACY' AND role = 'CHAIRMAN') AS legacy_chairmen,
  (SELECT count(*) FROM leadership_assignments WHERE source = 'LEGACY' AND role = 'MEMBER') AS legacy_members;
SQL
} | docker exec -i "$target_cid" psql -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db"

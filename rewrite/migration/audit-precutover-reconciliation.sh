#!/usr/bin/env bash
# Read-only pre-cutover reconciliation audit (no PII printed to stdout).
# Usage:
#   bash rewrite/migration/audit-precutover-reconciliation.sh --test [--export-worklist]
#   bash rewrite/migration/audit-precutover-reconciliation.sh --local [--export-worklist]
set -euo pipefail
umask 077

root=$(cd "$(dirname "$0")/../.." && pwd -P)
mode=''
export_worklist=false

for arg in "$@"; do
  case "$arg" in
    --test|--local)
      [ -z "$mode" ] || { printf 'Specify only one mode: --test or --local\n' >&2; exit 2; }
      mode="$arg"
      ;;
    --export-worklist)
      export_worklist=true
      ;;
    *)
      printf 'Usage: %s --test|--local [--export-worklist]\n' "$0" >&2
      exit 2
      ;;
  esac
done

[ -n "$mode" ] || { printf 'Usage: %s --test|--local [--export-worklist]\n' "$0" >&2; exit 2; }

work=$(mktemp -d "${TMPDIR:-/tmp}/sigap-audit-precutover.XXXXXX")
clone_cid=''
cleanup() {
  [ -n "$clone_cid" ] && docker rm -f "$clone_cid" >/dev/null 2>&1 || true
  rm -rf -- "$work"
}
trap cleanup EXIT

preview=$(docker compose -f "$root/rewrite/compose.yaml" --project-directory "$root/rewrite" ps -q db-rewrite)
[ -n "$preview" ] || { printf 'Preview database (db-rewrite) not running.\n' >&2; exit 1; }
project=$(docker inspect -f '{{ index .Config.Labels "com.docker.compose.project" }}' "$preview")
service=$(docker inspect -f '{{ index .Config.Labels "com.docker.compose.service" }}' "$preview")
port=$(docker port "$preview" 5432/tcp)
[ "$project" = sigap-rewrite-local ] && [ "$service" = db-rewrite ] && [ "$port" = 127.0.0.1:55432 ] || {
  printf 'Unexpected preview target.\n' >&2
  exit 1
}

target_cid="$preview"
target_user="sigap_rewrite_dev"
target_db="sigap_rewrite_dev"

if [ "$mode" = "--test" ]; then
  docker exec "$preview" pg_dump -U sigap_rewrite_dev -d sigap_rewrite_dev -Fc --no-owner --no-privileges > "$work/preview.dump"
  clone_cid=$(docker run -d --rm --network none \
    --tmpfs /var/lib/postgresql/data:rw,noexec,nosuid,size=512m \
    -e POSTGRES_USER=sigap_test -e POSTGRES_DB=sigap_test -e POSTGRES_HOST_AUTH_METHOD=trust \
    postgres:16)
  for _ in $(seq 1 60); do
    docker exec "$clone_cid" pg_isready -h 127.0.0.1 -U sigap_test -d sigap_test >/dev/null 2>&1 && break
    sleep 0.5
  done
  docker exec -i "$clone_cid" pg_restore -U sigap_test -d sigap_test --no-owner --no-privileges < "$work/preview.dump" >"$work/restore.out" 2>"$work/restore.err"
  target_cid="$clone_cid"
  target_user="sigap_test"
  target_db="sigap_test"
fi

echo "=== Pre-Cutover Reconciliation Readiness Audit ($mode, aggregate non-PII) ==="
docker exec -i "$target_cid" psql -X -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" \
  < "$root/rewrite/migration/audit-precutover-reconciliation.sql"

if [ "$export_worklist" = true ]; then
  out_dir="$root/rewrite/.local-backups/precutover-worklist.$(date +%Y%m%d-%H%M%S)"
  mkdir -p -m 700 "$out_dir"
  chmod 700 "$root/rewrite/.local-backups" "$out_dir"

  # Private local-only operator worklists (gitignored under rewrite/.local-backups).
  docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c "\copy (
    WITH grp AS (
      SELECT lower(btrim(username)) AS norm_username, count(*) AS cnt
      FROM identity_users
      GROUP BY lower(btrim(username))
      HAVING count(*) > 1
    )
    SELECT
      g.norm_username,
      u.id,
      u.legacy_id,
      u.username,
      u.display_name,
      COALESCE(r.name, '') AS role_name,
      u.enabled,
      COALESCE(t.active::text, '') AS teacher_active,
      COALESCE((SELECT string_agg(d.name || ' (' || d.group_scope || ')', '; ' ORDER BY d.name) FROM academic_teacher_dormitories td JOIN academic_dormitories d ON d.id = td.dormitory_id WHERE td.teacher_id = t.id), '') AS teacher_dormitories
    FROM identity_users u
    JOIN grp g ON g.norm_username = lower(btrim(u.username))
    LEFT JOIN identity_roles r ON r.id = u.role_id
    LEFT JOIN academic_teachers t ON t.user_id = u.id
    ORDER BY g.norm_username, u.username
  ) TO STDOUT WITH CSV HEADER" > "$out_dir/01-colliding-accounts.csv"

  docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c "\copy (
    SELECT
      u.id AS user_id,
      u.legacy_id AS user_legacy_id,
      u.username,
      t.id AS teacher_id,
      t.name AS teacher_name,
      u.enabled AS user_enabled,
      (SELECT count(*) FROM academic_schedule_versions s WHERE s.teacher_id = t.id AND s.active) AS active_schedules
    FROM academic_teachers t
    JOIN identity_users u ON u.id = t.user_id
    WHERE t.active
      AND NOT EXISTS (SELECT 1 FROM academic_teacher_dormitories td WHERE td.teacher_id = t.id)
    ORDER BY t.name, u.username
  ) TO STDOUT WITH CSV HEADER" > "$out_dir/02-active-teachers-without-dormitories.csv"

  docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c "\copy (
    SELECT
      u.id,
      u.legacy_id,
      u.username,
      u.display_name,
      COALESCE(r.name, '') AS role_name,
      u.enabled,
      u.all_dormitories,
      COALESCE((SELECT string_agg(g.group_scope, ',' ORDER BY g.group_scope) FROM access_user_groups g WHERE g.user_id = u.id), '') AS current_groups,
      COALESCE((SELECT string_agg(d.name || ' (' || d.group_scope || ')', '; ' ORDER BY d.name) FROM access_user_dormitories ud JOIN academic_dormitories d ON d.id = ud.dormitory_id WHERE ud.user_id = u.id), '') AS current_dormitories,
      COALESCE((SELECT string_agg(d.name || ' (' || d.group_scope || ')', '; ' ORDER BY d.name) FROM access_scope_review rv JOIN academic_dormitories d ON d.id = rv.dormitory_id WHERE rv.user_id = u.id AND rv.resolved_at IS NULL), '') AS legacy_scope_review_hints
    FROM identity_users u
    LEFT JOIN identity_roles r ON r.id = u.role_id
    WHERE COALESCE(r.name, '') <> 'PENGAJAR'
    ORDER BY COALESCE(r.name, ''), u.username
  ) TO STDOUT WITH CSV HEADER" > "$out_dir/03-non-pengajar-accounts.csv"

  docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c "\copy (
    SELECT
      s.id AS schedule_id,
      s.legacy_id,
      d.name AS dormitory_name,
      d.group_scope,
      c.name AS class_name,
      t.name AS teacher_name,
      s.day_of_week,
      s.valid_from,
      s.valid_to,
      s.time_basis,
      (s.valid_to IS NOT NULL AND s.valid_to < s.valid_from) AS inverted_interval,
      (s.valid_to IS NOT NULL AND s.valid_to <= now()) AS already_expired
    FROM academic_schedule_versions s
    JOIN academic_classes c ON c.id = s.class_id
    JOIN academic_dormitories d ON d.id = c.dormitory_id
    JOIN academic_teachers t ON t.id = s.teacher_id
    WHERE s.active
      AND (
        (s.valid_to IS NOT NULL AND s.valid_to < s.valid_from)
        OR (s.valid_to IS NOT NULL AND s.valid_to <= now())
      )
    ORDER BY d.name, c.name, s.id
  ) TO STDOUT WITH CSV HEADER" > "$out_dir/04-schedule-anomalies.csv"

  docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c "\copy (
    SELECT
      s.id AS schedule_id,
      s.legacy_id,
      d.name AS dormitory_name,
      d.group_scope,
      c.name AS class_name,
      t.id AS teacher_id,
      t.name AS teacher_name,
      t.active AS teacher_active,
      u.username,
      s.day_of_week,
      s.valid_from,
      s.valid_to
    FROM academic_schedule_versions s
    JOIN academic_classes c ON c.id = s.class_id
    JOIN academic_dormitories d ON d.id = c.dormitory_id
    JOIN academic_teachers t ON t.id = s.teacher_id
    LEFT JOIN identity_users u ON u.id = t.user_id
    WHERE s.active AND NOT t.active
    ORDER BY t.name, d.name, c.name, s.id
  ) TO STDOUT WITH CSV HEADER" > "$out_dir/05-inactive-teachers-with-active-schedules.csv"

  docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c "\copy (
    SELECT
      st.id AS student_id,
      st.legacy_id,
      st.nis,
      st.name AS student_name,
      st.status,
      st.group_scope,
      COALESCE(d.name, '') AS dormitory_name,
      COALESCE(ld.name, '') AS last_dormitory_name,
      COALESCE((SELECT string_agg(ex.reason, '; ' ORDER BY ex.reason) FROM local_migration_exceptions ex WHERE ex.entity_type = 'student' AND ex.legacy_id = st.legacy_id), '') AS migration_exception_reason
    FROM academic_students st
    LEFT JOIN academic_dormitories d ON d.id = st.dormitory_id
    LEFT JOIN academic_dormitories ld ON ld.id = st.last_dormitory_id
    WHERE (st.status = 'ACTIVE' AND st.dormitory_id IS NULL)
       OR (st.status <> 'ACTIVE' AND st.dormitory_id IS NULL AND st.last_dormitory_id IS NULL)
       OR EXISTS (SELECT 1 FROM local_migration_exceptions ex WHERE ex.entity_type = 'student' AND ex.legacy_id = st.legacy_id)
    ORDER BY st.status, st.name, st.id
  ) TO STDOUT WITH CSV HEADER" > "$out_dir/06-student-dormitory-anomalies.csv"

  docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -c "\copy (
    SELECT
      sv.id AS sks_version_id,
      sv.legacy_id,
      COALESCE(tr.name, '') AS track_name,
      sv.name AS sks_name,
      COALESCE(sv.sks_key, '') AS sks_key,
      sv.passing_grade,
      sv.valid_from,
      sv.valid_to,
      sv.deleted_at
    FROM academic_sks_versions sv
    LEFT JOIN academic_tracks tr ON tr.id = sv.track_id
    WHERE sv.valid_to IS NOT NULL AND sv.valid_to < sv.valid_from
    ORDER BY COALESCE(tr.name, ''), sv.valid_from, sv.id
  ) TO STDOUT WITH CSV HEADER" > "$out_dir/07-sks-inverted-intervals.csv"

  docker exec -i "$target_cid" psql -X -q -v ON_ERROR_STOP=1 -U "$target_user" -d "$target_db" -tA -c "
    SELECT jsonb_pretty(
      jsonb_build_object(
        'version', 1,
        'notes', 'Local operator reconciliation manifest — fill enable/groupScopes/dormitoryNames before running reconcile-and-activate.sh',
        'autoOnboardSingleGroupActiveTeachers', true,
        'accounts', COALESCE((
          WITH colliding AS (
            SELECT lower(btrim(username)) AS norm_username
            FROM identity_users
            GROUP BY lower(btrim(username))
            HAVING count(*) > 1
          )
          SELECT jsonb_agg(row_data ORDER BY row_data->>'roleName', row_data->>'identifier')
          FROM (
            SELECT jsonb_build_object(
              'matchBy', 'id',
              'identifier', u.id::text,
              'usernameRef', u.username,
              'enable', u.enabled,
              'roleName', COALESCE(r.name, NULL),
              'groupScopes', COALESCE((SELECT jsonb_agg(g.group_scope ORDER BY g.group_scope) FROM access_user_groups g WHERE g.user_id = u.id), '[]'::jsonb),
              'allDormitories', u.all_dormitories,
              'dormitoryNames', COALESCE((SELECT jsonb_agg(d.name ORDER BY d.name) FROM access_user_dormitories ud JOIN academic_dormitories d ON d.id = ud.dormitory_id WHERE ud.user_id = u.id), '[]'::jsonb),
              'reason', CASE
                WHEN EXISTS (SELECT 1 FROM colliding col WHERE col.norm_username = lower(btrim(u.username)))
                  THEN 'RECONCILE_COLLIDING_USERNAME'
                WHEN COALESCE(r.name, '') <> 'PENGAJAR'
                  THEN 'RECONCILE_NON_PENGAJAR'
                ELSE 'RECONCILE_ACTIVE_TEACHER_WITHOUT_DORM'
              END
            ) AS row_data
            FROM identity_users u
            LEFT JOIN identity_roles r ON r.id = u.role_id
            LEFT JOIN academic_teachers t ON t.user_id = u.id
            WHERE u.legacy_id IS NOT NULL
              AND (
                EXISTS (SELECT 1 FROM colliding col WHERE col.norm_username = lower(btrim(u.username)))
                OR COALESCE(r.name, '') <> 'PENGAJAR'
                OR (COALESCE(r.name, '') = 'PENGAJAR' AND t.active IS TRUE AND NOT EXISTS (SELECT 1 FROM academic_teacher_dormitories td WHERE td.teacher_id = t.id))
              )
          ) sub
        ), '[]'::jsonb)
      )
    )
  " > "$out_dir/manifest-draft.json"

  chmod 600 "$out_dir"/*
  printf 'Private operator worklists & manifest draft exported to (gitignored, chmod 700/600):\n  %s\n' "$out_dir"
fi

\set ON_ERROR_STOP on
-- Non-PII pre-cutover reconciliation readiness audit.
-- Outputs ONLY aggregate counts and role/category summaries (never usernames, names, hashes, or IDs).
BEGIN READ ONLY;

WITH normalized_users AS (
  SELECT
    u.id,
    u.legacy_id,
    u.enabled,
    u.all_dormitories,
    u.password_hash,
    u.role_id,
    r.name AS role_name,
    lower(btrim(u.username)) AS norm_username,
    count(*) OVER (PARTITION BY lower(btrim(u.username))) AS norm_group_size
  FROM identity_users u
  LEFT JOIN identity_roles r ON r.id = u.role_id
),
teacher_dorm_stats AS (
  SELECT
    t.id AS teacher_id,
    t.user_id,
    t.active AS teacher_active,
    count(td.dormitory_id) AS dorm_count,
    count(DISTINCT d.group_scope) AS distinct_group_count,
    min(d.group_scope) AS single_group_scope
  FROM academic_teachers t
  LEFT JOIN academic_teacher_dormitories td ON td.teacher_id = t.id
  LEFT JOIN academic_dormitories d ON d.id = td.dormitory_id
  GROUP BY t.id, t.user_id, t.active
)
SELECT
  'accounts_summary' AS section,
  count(*) AS total_users,
  count(*) FILTER (WHERE legacy_id IS NOT NULL) AS legacy_users,
  count(*) FILTER (WHERE enabled) AS enabled_users,
  count(*) FILTER (WHERE NOT enabled) AS disabled_users,
  count(*) FILTER (WHERE norm_group_size > 1) AS colliding_accounts,
  count(DISTINCT norm_username) FILTER (WHERE norm_group_size > 1) AS colliding_groups,
  count(*) FILTER (
    WHERE enabled AND NOT all_dormitories AND (
      NOT EXISTS (SELECT 1 FROM access_user_groups g WHERE g.user_id = nu.id)
      OR NOT EXISTS (SELECT 1 FROM access_user_dormitories d WHERE d.user_id = nu.id)
    )
  ) AS enabled_missing_scope
FROM normalized_users nu;

WITH normalized_users AS (
  SELECT
    u.id,
    u.enabled,
    u.password_hash,
    r.name AS role_name,
    count(*) OVER (PARTITION BY lower(btrim(u.username))) AS norm_group_size
  FROM identity_users u
  LEFT JOIN identity_roles r ON r.id = u.role_id
),
teacher_dorm_stats AS (
  SELECT
    t.id AS teacher_id,
    t.user_id,
    t.active AS teacher_active,
    count(td.dormitory_id) AS dorm_count,
    count(DISTINCT d.group_scope) AS distinct_group_count
  FROM academic_teachers t
  LEFT JOIN academic_teacher_dormitories td ON td.teacher_id = t.id
  LEFT JOIN academic_dormitories d ON d.id = td.dormitory_id
  GROUP BY t.id, t.user_id, t.active
)
SELECT
  'pengajar_readiness' AS section,
  count(*) AS pengajar_users_total,
  count(*) FILTER (WHERE nu.enabled) AS pengajar_currently_enabled,
  count(*) FILTER (WHERE tds.teacher_id IS NOT NULL) AS linked_to_teacher,
  count(*) FILTER (WHERE tds.teacher_active IS TRUE) AS linked_active_teacher,
  count(*) FILTER (
    WHERE tds.teacher_active IS TRUE
      AND nu.norm_group_size = 1
      AND nu.password_hash ~ '^\$2[aby]\$(0[4-9]|1[0-4])\$[./A-Za-z0-9]{53}$'
      AND tds.dorm_count >= 1
      AND tds.distinct_group_count = 1
  ) AS auto_onboard_ready,
  count(*) FILTER (WHERE tds.teacher_active IS TRUE AND tds.dorm_count = 0) AS active_teacher_no_dorm,
  count(*) FILTER (WHERE tds.teacher_active IS TRUE AND tds.distinct_group_count > 1) AS active_teacher_multi_group,
  count(*) FILTER (WHERE nu.norm_group_size > 1) AS pengajar_colliding_username,
  count(*) FILTER (
    WHERE tds.teacher_active IS TRUE
      AND EXISTS (SELECT 1 FROM academic_schedule_versions s WHERE s.teacher_id = tds.teacher_id AND s.active)
  ) AS active_teacher_with_active_schedules
FROM normalized_users nu
LEFT JOIN teacher_dorm_stats tds ON tds.user_id = nu.id
WHERE nu.role_name = 'PENGAJAR';

WITH normalized_users AS (
  SELECT
    u.id,
    u.legacy_id,
    u.enabled,
    u.all_dormitories,
    COALESCE(r.name, '(NO_ROLE)') AS role_name,
    count(*) OVER (PARTITION BY lower(btrim(u.username))) AS norm_group_size
  FROM identity_users u
  LEFT JOIN identity_roles r ON r.id = u.role_id
)
SELECT
  'non_pengajar_by_role' AS section,
  role_name,
  count(*) AS total_accounts,
  count(*) FILTER (WHERE legacy_id IS NOT NULL) AS legacy_accounts,
  count(*) FILTER (WHERE enabled) AS enabled_accounts,
  count(*) FILTER (WHERE norm_group_size > 1) AS colliding_accounts,
  count(*) FILTER (WHERE EXISTS (
    SELECT 1 FROM access_scope_review rv WHERE rv.user_id = nu.id AND rv.resolved_at IS NULL
  )) AS unresolved_scope_review,
  count(*) FILTER (WHERE EXISTS (SELECT 1 FROM access_manageable_dormitories(nu.id))) AS has_manageable_dorm
FROM normalized_users nu
WHERE role_name <> 'PENGAJAR'
GROUP BY role_name
ORDER BY role_name;

SELECT
  'schedule_readiness' AS section,
  count(*) AS total_schedules,
  count(*) FILTER (WHERE s.active) AS active_schedules,
  count(*) FILTER (
    WHERE s.active AND EXISTS (
      SELECT 1 FROM academic_teacher_dormitories td
      JOIN academic_classes c ON c.id = s.class_id
      WHERE td.teacher_id = s.teacher_id AND td.dormitory_id = c.dormitory_id
    )
  ) AS active_matching_teacher_dorm,
  count(*) FILTER (
    WHERE s.active AND s.valid_to IS NOT NULL AND s.valid_to < s.valid_from
  ) AS active_inverted_intervals,
  count(*) FILTER (
    WHERE s.active AND s.valid_to IS NOT NULL AND s.valid_to <= now()
  ) AS active_already_expired,
  count(*) FILTER (
    WHERE s.active AND EXISTS (
      SELECT 1 FROM academic_teachers t WHERE t.id = s.teacher_id AND NOT t.active
    )
  ) AS active_schedules_for_inactive_teacher
FROM academic_schedule_versions s;

SELECT
  'domain_anomalies' AS section,
  (SELECT count(*) FROM academic_students WHERE status = 'ACTIVE' AND dormitory_id IS NULL) AS active_students_no_dorm,
  (SELECT count(*) FROM academic_students WHERE status <> 'ACTIVE' AND dormitory_id IS NULL AND last_dormitory_id IS NULL) AS exited_students_no_dorm,
  (SELECT count(*) FROM local_migration_exceptions) AS student_migration_exceptions,
  (SELECT count(*) FROM academic_sks_versions WHERE deleted_at IS NULL AND valid_to IS NOT NULL AND valid_to < valid_from) AS sks_inverted_intervals,
  (SELECT count(*) FROM academic_teacher_substitute_pairs WHERE valid_to IS NULL) AS active_substitute_pairs,
  (SELECT count(*) FROM academic_class_homeroom_assignments WHERE valid_to IS NULL) AS active_homeroom_assignments,
  (SELECT count(*) FROM academic_legacy_teacher_attendance_records WHERE source_status = 'ABSENT') AS legacy_teacher_absent_rows;

SELECT
  'role_permission_counts' AS section,
  r.name AS role_name,
  count(arp.permission_id) AS permission_count,
  count(arp.permission_id) FILTER (WHERE ap.resource = 'teacher.schedule' AND ap.action = 'view') AS has_teacher_schedule_view,
  count(arp.permission_id) FILTER (WHERE ap.resource = 'dormitory.schedule' AND ap.action = 'view') AS has_dormitory_schedule_view,
  count(arp.permission_id) FILTER (WHERE ap.resource = 'attendance' AND ap.action IN ('view', 'create')) AS attendance_view_create_count
FROM identity_roles r
LEFT JOIN access_role_permissions arp ON arp.role_id = r.id
LEFT JOIN access_permissions ap ON ap.id = arp.permission_id
GROUP BY r.name
ORDER BY r.name;

COMMIT;

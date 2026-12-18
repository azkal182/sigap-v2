\set ON_ERROR_STOP on
-- Idempotent post-V1 unification for fresh full cutover imports:
-- Moves KEAMANAN legacy permits -> security_gate_passes, KESEHATAN legacy permits -> health_visits,
-- cleans those migrated rows/snapshots from academic_legacy_permits, and ensures operational
-- role permissions exist for KEAMANAN & KESEHATAN roles when present.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sigap-v3-v4-unify-legacy-permits', 0));

DO $$ BEGIN
  IF current_database() NOT IN ('sigap_test', 'sigap_rewrite_dev')
     AND current_database() IS DISTINCT FROM NULLIF(current_setting('sigap.authorized_target_db', true), '') THEN
    RAISE EXCEPTION 'Unexpected target database for permit unification: %', current_database();
  END IF;
END $$;

-- 1. Move KEAMANAN legacy permits -> security_gate_passes (idempotent via legacy_permit_id / id)
WITH keamanan_legacy AS (
  SELECT
    p.id,
    p.legacy_id,
    p.student_id,
    COALESCE(
      s.dormitory_id,
      (
        SELECT h.dormitory_id
        FROM academic_student_dormitory_history h
        WHERE h.student_id = p.student_id
        ORDER BY h.start_at DESC NULLS LAST, h.id DESC
        LIMIT 1
      )
    ) AS resolved_dormitory_id,
    p.created_by_user_id,
    (p.start_at AT TIME ZONE 'UTC') AS departed_at_tz,
    CASE
      WHEN p.end_at IS NOT NULL AND (p.end_at AT TIME ZONE 'UTC') >= clock_timestamp()
        THEN (p.end_at AT TIME ZONE 'UTC')
      ELSE NULL
    END AS expected_return_at_tz,
    CASE
      WHEN p.end_at IS NOT NULL AND (p.end_at AT TIME ZONE 'UTC') < clock_timestamp()
        THEN (p.end_at AT TIME ZONE 'UTC')
      ELSE NULL
    END AS returned_at_tz,
    COALESCE(NULLIF(left(btrim(p.reason), 180), ''), 'Izin keamanan legacy') AS destination_text,
    (p.source_created_at AT TIME ZONE 'UTC') AS created_at_tz,
    (p.source_updated_at AT TIME ZONE 'UTC') AS updated_at_tz
  FROM academic_legacy_permits p
  JOIN academic_students s ON s.id = p.student_id
  JOIN identity_users u ON u.id = p.created_by_user_id
  JOIN identity_roles r ON r.id = u.role_id
  WHERE r.name = 'KEAMANAN'
),
inserted AS (
  INSERT INTO security_gate_passes (
    id,
    student_id,
    dormitory_id,
    group_scope,
    departed_at,
    expected_return_at,
    returned_at,
    destination,
    note,
    recorded_by_user_id,
    returned_by_user_id,
    revision,
    source,
    legacy_permit_id,
    created_at,
    updated_at
  )
  SELECT
    k.id,
    k.student_id,
    d.id,
    d.group_scope,
    k.departed_at_tz,
    k.expected_return_at_tz,
    k.returned_at_tz,
    k.destination_text,
    'Migrasi izin keamanan legacy',
    k.created_by_user_id,
    NULL,
    0,
    'LEGACY',
    k.legacy_id,
    k.created_at_tz,
    k.updated_at_tz
  FROM keamanan_legacy k
  JOIN academic_dormitories d ON d.id = k.resolved_dormitory_id
  ON CONFLICT (id) DO NOTHING
  RETURNING id, legacy_permit_id
),
deleted_snapshots AS (
  DELETE FROM academic_legacy_permit_snapshots snap
  USING inserted ins
  WHERE snap.legacy_id = ins.legacy_permit_id
  RETURNING snap.legacy_id
)
DELETE FROM academic_legacy_permits p
USING inserted ins
WHERE p.id = ins.id;

-- 2. Move KESEHATAN legacy permits -> health_visits (idempotent via legacy_permit_id / id)
WITH kesehatan_legacy AS (
  SELECT
    p.id,
    p.legacy_id,
    p.student_id,
    COALESCE(
      s.dormitory_id,
      (
        SELECT h.dormitory_id
        FROM academic_student_dormitory_history h
        WHERE h.student_id = p.student_id
        ORDER BY h.start_at DESC NULLS LAST, h.id DESC
        LIMIT 1
      )
    ) AS resolved_dormitory_id,
    p.created_by_user_id,
    (p.start_at AT TIME ZONE 'UTC') AS arrived_at_tz,
    CASE
      WHEN p.end_at IS NOT NULL AND (p.end_at AT TIME ZONE 'UTC') < clock_timestamp()
        THEN (p.end_at AT TIME ZONE 'UTC')
      ELSE NULL
    END AS returned_at_tz,
    COALESCE(NULLIF(left(btrim(p.reason), 900), ''), 'Izin kesehatan legacy') AS complaint_text,
    (p.source_created_at AT TIME ZONE 'UTC') AS created_at_tz,
    (p.source_updated_at AT TIME ZONE 'UTC') AS updated_at_tz
  FROM academic_legacy_permits p
  JOIN academic_students s ON s.id = p.student_id
  JOIN identity_users u ON u.id = p.created_by_user_id
  JOIN identity_roles r ON r.id = u.role_id
  WHERE r.name = 'KESEHATAN'
),
inserted AS (
  INSERT INTO health_visits (
    id,
    student_id,
    dormitory_id,
    group_scope,
    arrived_at,
    returned_at,
    is_inpatient,
    complaint,
    care_note,
    recorded_by_user_id,
    returned_by_user_id,
    revision,
    source,
    legacy_permit_id,
    created_at,
    updated_at
  )
  SELECT
    k.id,
    k.student_id,
    d.id,
    d.group_scope,
    k.arrived_at_tz,
    k.returned_at_tz,
    false,
    k.complaint_text,
    'Migrasi izin kesehatan legacy',
    k.created_by_user_id,
    NULL,
    0,
    'LEGACY',
    k.legacy_id,
    k.created_at_tz,
    k.updated_at_tz
  FROM kesehatan_legacy k
  JOIN academic_dormitories d ON d.id = k.resolved_dormitory_id
  ON CONFLICT (id) DO NOTHING
  RETURNING id, legacy_permit_id
),
deleted_snapshots AS (
  DELETE FROM academic_legacy_permit_snapshots snap
  USING inserted ins
  WHERE snap.legacy_id = ins.legacy_permit_id
  RETURNING snap.legacy_id
)
DELETE FROM academic_legacy_permits p
USING inserted ins
WHERE p.id = ins.id;

-- 3. Grant default operational permissions to KEAMANAN, KESEHATAN, and full permissions to ADMIN after V0 role import
INSERT INTO access_role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM identity_roles r
JOIN access_permissions p
  ON r.name = 'ADMIN'
  OR (
    r.name = 'KEAMANAN'
    AND p.resource = 'security.gate'
    AND p.action IN ('view', 'record')
  )
  OR (
    r.name = 'KESEHATAN'
    AND p.resource = 'health.visit'
    AND p.action IN ('view', 'record')
  )
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- 4. Assert zero unmigrated KEAMANAN/KESEHATAN permits remain in academic_legacy_permits
DO $$
DECLARE
  v_leftover integer;
BEGIN
  SELECT count(*) INTO v_leftover
  FROM academic_legacy_permits p
  JOIN identity_users u ON u.id = p.created_by_user_id
  JOIN identity_roles r ON r.id = u.role_id
  WHERE r.name IN ('KEAMANAN', 'KESEHATAN');
  IF v_leftover > 0 THEN
    RAISE EXCEPTION 'Unmigrated KEAMANAN/KESEHATAN permits left in academic_legacy_permits: %', v_leftover;
  END IF;
END $$;

COMMIT;

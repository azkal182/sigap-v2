-- V3: Unify legacy KEAMANAN permits into security_gate_passes and clean up
-- migrated KEAMANAN rows from academic_legacy_permits and legacy-list audit.

ALTER TABLE security_gate_passes
  ADD COLUMN source text NOT NULL DEFAULT 'OPERATIONAL' CHECK (source IN ('OPERATIONAL', 'LEGACY')),
  ADD COLUMN legacy_permit_id text UNIQUE;

CREATE INDEX security_gate_passes_source_idx
  ON security_gate_passes(source, departed_at DESC);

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

-- Clean up separate legacy-list audit action now that legacy permits are unified.
DELETE FROM security_gate_audit_events
WHERE action = 'security.legacy_list';

ALTER TABLE security_gate_audit_events
  DROP CONSTRAINT IF EXISTS security_gate_audit_events_action_check;

ALTER TABLE security_gate_audit_events
  ADD CONSTRAINT security_gate_audit_events_action_check
  CHECK (action IN (
    'security.gate_list',
    'security.gate_depart',
    'security.gate_return',
    'security.gate_correct'
  ));

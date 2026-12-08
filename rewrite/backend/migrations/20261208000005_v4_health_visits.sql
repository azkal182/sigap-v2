-- V4: UKS health visits, inpatient tracking, corrections, audit, permissions,
-- and unified migration of legacy KESEHATAN permits into health_visits.

CREATE TABLE health_visits (
  id uuid PRIMARY KEY,
  student_id uuid NOT NULL REFERENCES academic_students(id) ON DELETE RESTRICT,
  dormitory_id uuid NOT NULL REFERENCES academic_dormitories(id) ON DELETE RESTRICT,
  group_scope text NOT NULL CHECK (group_scope IN ('PUTRA', 'PUTRI')),
  arrived_at timestamptz NOT NULL,
  returned_at timestamptz,
  is_inpatient boolean NOT NULL DEFAULT false,
  complaint text NOT NULL CHECK (length(btrim(complaint)) > 0 AND octet_length(btrim(complaint)) <= 1000),
  care_note text CHECK (care_note IS NULL OR octet_length(care_note) <= 1000),
  recorded_by_user_id uuid NOT NULL REFERENCES identity_users(id) ON DELETE RESTRICT,
  returned_by_user_id uuid REFERENCES identity_users(id) ON DELETE RESTRICT,
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  source text NOT NULL DEFAULT 'OPERATIONAL' CHECK (source IN ('OPERATIONAL', 'LEGACY')),
  legacy_permit_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (returned_at IS NULL OR returned_at >= arrived_at)
);

-- Prevent concurrent duplicate active UKS visits for the same student.
CREATE UNIQUE INDEX health_visits_active_student_uidx
  ON health_visits(student_id)
  WHERE returned_at IS NULL;

CREATE INDEX health_visits_dorm_state_idx
  ON health_visits(dormitory_id, returned_at, arrived_at DESC);

CREATE INDEX health_visits_student_idx
  ON health_visits(student_id, arrived_at DESC);

CREATE INDEX health_visits_source_idx
  ON health_visits(source, arrived_at DESC);

CREATE TABLE health_visit_corrections (
  id uuid PRIMARY KEY,
  visit_id uuid NOT NULL REFERENCES health_visits(id) ON DELETE RESTRICT,
  actor_id uuid NOT NULL REFERENCES identity_users(id) ON DELETE RESTRICT,
  old_arrived_at timestamptz NOT NULL,
  new_arrived_at timestamptz NOT NULL,
  old_returned_at timestamptz,
  new_returned_at timestamptz,
  old_is_inpatient boolean NOT NULL,
  new_is_inpatient boolean NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) > 0 AND octet_length(btrim(reason)) <= 1000),
  corrected_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- Audit table strictly stores non-sensitive metadata (never complaint/care_note).
CREATE TABLE health_visit_audit_events (
  id uuid PRIMARY KEY,
  actor_id uuid REFERENCES identity_users(id),
  request_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN (
    'health.visit_list',
    'health.visit_create',
    'health.visit_return',
    'health.visit_correct'
  )),
  outcome text NOT NULL CHECK (outcome IN ('success', 'denied')),
  target_id uuid,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX health_visit_audit_time_idx
  ON health_visit_audit_events(occurred_at DESC, id);

INSERT INTO access_permissions(id, resource, action) VALUES
  ('feafdd6c-8915-4f54-9e7a-699284f4d401', 'health.visit', 'view'),
  ('feafdd6c-8915-4f54-9e7a-699284f4d402', 'health.visit', 'record'),
  ('feafdd6c-8915-4f54-9e7a-699284f4d403', 'health.visit', 'correct')
ON CONFLICT (resource, action) DO NOTHING;

-- Unify legacy KESEHATAN permits into health_visits and clean migrated rows
-- from academic_legacy_permits so V1 attendance preview never double-counts.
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

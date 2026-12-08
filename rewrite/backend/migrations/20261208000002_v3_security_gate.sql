-- V3: Security gate departure/return tracking, corrections, audit, and permissions.

CREATE TABLE security_gate_passes (
  id uuid PRIMARY KEY,
  student_id uuid NOT NULL REFERENCES academic_students(id) ON DELETE RESTRICT,
  dormitory_id uuid NOT NULL REFERENCES academic_dormitories(id) ON DELETE RESTRICT,
  group_scope text NOT NULL CHECK (group_scope IN ('PUTRA', 'PUTRI')),
  departed_at timestamptz NOT NULL,
  expected_return_at timestamptz,
  returned_at timestamptz,
  destination text NOT NULL CHECK (length(btrim(destination)) > 0 AND octet_length(btrim(destination)) <= 200),
  note text CHECK (note IS NULL OR octet_length(note) <= 500),
  recorded_by_user_id uuid NOT NULL REFERENCES identity_users(id) ON DELETE RESTRICT,
  returned_by_user_id uuid REFERENCES identity_users(id) ON DELETE RESTRICT,
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (expected_return_at IS NULL OR expected_return_at >= departed_at),
  CHECK (returned_at IS NULL OR returned_at >= departed_at)
);

-- Prevent concurrent duplicate active departure records for the same student.
CREATE UNIQUE INDEX security_gate_passes_active_student_uidx
  ON security_gate_passes(student_id)
  WHERE returned_at IS NULL;

CREATE INDEX security_gate_passes_dorm_state_idx
  ON security_gate_passes(dormitory_id, returned_at, departed_at DESC);

CREATE INDEX security_gate_passes_student_idx
  ON security_gate_passes(student_id, departed_at DESC);

CREATE TABLE security_gate_pass_corrections (
  id uuid PRIMARY KEY,
  pass_id uuid NOT NULL REFERENCES security_gate_passes(id) ON DELETE RESTRICT,
  actor_id uuid NOT NULL REFERENCES identity_users(id) ON DELETE RESTRICT,
  old_departed_at timestamptz NOT NULL,
  new_departed_at timestamptz NOT NULL,
  old_expected_return_at timestamptz,
  new_expected_return_at timestamptz,
  old_returned_at timestamptz,
  new_returned_at timestamptz,
  reason text NOT NULL CHECK (length(btrim(reason)) > 0 AND octet_length(btrim(reason)) <= 1000),
  corrected_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE security_gate_audit_events (
  id uuid PRIMARY KEY,
  actor_id uuid REFERENCES identity_users(id),
  request_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN (
    'security.gate_list',
    'security.gate_depart',
    'security.gate_return',
    'security.gate_correct'
  )),
  outcome text NOT NULL CHECK (outcome IN ('success', 'denied')),
  target_id uuid,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX security_gate_audit_time_idx
  ON security_gate_audit_events(occurred_at DESC, id);

INSERT INTO access_permissions(id, resource, action) VALUES
  ('feafdd6c-8915-4f54-9e7a-699284f4d301', 'security.gate', 'view'),
  ('feafdd6c-8915-4f54-9e7a-699284f4d302', 'security.gate', 'record'),
  ('feafdd6c-8915-4f54-9e7a-699284f4d303', 'security.gate', 'correct')
ON CONFLICT (resource, action) DO NOTHING;

-- V2: Teacher attendance operational & legacy listing, corrections, and authorized emergency override.

ALTER TABLE academic_attendance_sessions
  ALTER COLUMN actual_teacher_id DROP NOT NULL;

ALTER TABLE academic_attendance_sessions
  ADD COLUMN filled_by_mode text NOT NULL DEFAULT 'PRIMARY'
    CHECK (filled_by_mode IN ('PRIMARY', 'SUBSTITUTE', 'AUTHORIZED_OVERRIDE'));

UPDATE academic_attendance_sessions
SET filled_by_mode = 'SUBSTITUTE'
WHERE actual_teacher_id IS NOT NULL AND actual_teacher_id <> primary_teacher_id;

ALTER TABLE academic_attendance_teacher_statuses
  ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  ADD COLUMN role_in_session text NOT NULL DEFAULT 'PRIMARY'
    CHECK (role_in_session IN ('PRIMARY', 'SUBSTITUTE', 'OVERRIDE'));

ALTER TABLE academic_attendance_teacher_statuses
  ADD CONSTRAINT academic_attendance_teacher_statuses_id_key UNIQUE (id);

ALTER TABLE academic_attendance_teacher_statuses
  DROP CONSTRAINT IF EXISTS academic_attendance_teacher_statuses_status_check;

ALTER TABLE academic_attendance_teacher_statuses
  ADD CONSTRAINT academic_attendance_teacher_statuses_status_check
    CHECK (status IN ('PRESENT', 'SICK', 'PERMIT', 'ABSENT'));

UPDATE academic_attendance_teacher_statuses ts
SET role_in_session = 'SUBSTITUTE'
FROM academic_attendance_sessions s
WHERE s.id = ts.session_id AND ts.teacher_id <> s.primary_teacher_id;

CREATE TABLE academic_teacher_attendance_corrections (
  id uuid PRIMARY KEY,
  record_id uuid NOT NULL REFERENCES academic_attendance_teacher_statuses(id),
  actor_id uuid NOT NULL REFERENCES identity_users(id),
  old_status text NOT NULL CHECK (old_status IN ('PRESENT', 'SICK', 'PERMIT', 'ABSENT')),
  new_status text NOT NULL CHECK (new_status IN ('PRESENT', 'SICK', 'PERMIT', 'ABSENT')),
  reason text NOT NULL CHECK (length(btrim(reason)) > 0 AND octet_length(btrim(reason)) <= 1000),
  corrected_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE academic_legacy_teacher_attendance_records
  ADD COLUMN source_status text,
  ADD COLUMN revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0);

UPDATE academic_legacy_teacher_attendance_records
SET source_status = status
WHERE source_status IS NULL;

ALTER TABLE academic_legacy_teacher_attendance_records
  ALTER COLUMN source_status SET NOT NULL,
  ADD CONSTRAINT academic_legacy_teacher_attendance_source_status_check
    CHECK (source_status IN ('PRESENT', 'SICK', 'PERMIT', 'ABSENT'));

CREATE TABLE academic_legacy_teacher_attendance_corrections (
  id uuid PRIMARY KEY,
  record_id uuid NOT NULL REFERENCES academic_legacy_teacher_attendance_records(id),
  actor_id uuid NOT NULL REFERENCES identity_users(id),
  old_status text NOT NULL CHECK (old_status IN ('PRESENT', 'SICK', 'PERMIT', 'ABSENT')),
  new_status text NOT NULL CHECK (new_status IN ('PRESENT', 'SICK', 'PERMIT', 'ABSENT')),
  reason text NOT NULL CHECK (length(btrim(reason)) > 0 AND octet_length(btrim(reason)) <= 1000),
  corrected_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE academic_attendance_audit_events
  DROP CONSTRAINT IF EXISTS academic_attendance_audit_events_action_check;

ALTER TABLE academic_attendance_audit_events
  ADD CONSTRAINT academic_attendance_audit_events_action_check
    CHECK (action IN (
      'attendance.preview',
      'attendance.submit',
      'attendance.correct',
      'attendance.monitor',
      'attendance.correction_list',
      'attendance.teacher_list',
      'attendance.teacher_correct'
    ));

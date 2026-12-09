-- V5: Exam registrations, exam results (with passing_grade_snapshot and attempt_number),
-- result corrections, audit events, and permissions.

CREATE TABLE academic_exam_registrations (
  id uuid PRIMARY KEY,
  legacy_id text UNIQUE,
  student_id uuid NOT NULL REFERENCES academic_students(id) ON DELETE RESTRICT,
  dormitory_id uuid NOT NULL REFERENCES academic_dormitories(id) ON DELETE RESTRICT,
  group_scope text NOT NULL CHECK (group_scope IN ('PUTRA', 'PUTRI')),
  sks_version_id uuid NOT NULL REFERENCES academic_sks_versions(id) ON DELETE RESTRICT,
  scheduled_at timestamptz,
  scheduled_date date,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'COMPLETED', 'CANCELLED')),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  source text NOT NULL DEFAULT 'OPERATIONAL' CHECK (source IN ('OPERATIONAL', 'LEGACY')),
  created_by_user_id uuid REFERENCES identity_users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- Prevent duplicate non-cancelled operational registrations for the same student + SKS on the same Jakarta day.
CREATE UNIQUE INDEX academic_exam_registrations_active_day_uidx
  ON academic_exam_registrations(student_id, sks_version_id, scheduled_date)
  WHERE status <> 'CANCELLED' AND scheduled_date IS NOT NULL AND source = 'OPERATIONAL';

CREATE INDEX academic_exam_registrations_dorm_status_idx
  ON academic_exam_registrations(dormitory_id, status, scheduled_at DESC, created_at DESC);

CREATE INDEX academic_exam_registrations_student_idx
  ON academic_exam_registrations(student_id, created_at DESC);

CREATE INDEX academic_exam_registrations_sks_idx
  ON academic_exam_registrations(sks_version_id, created_at DESC);

CREATE TABLE academic_exam_results (
  id uuid PRIMARY KEY,
  legacy_id text UNIQUE,
  registration_id uuid NOT NULL UNIQUE REFERENCES academic_exam_registrations(id) ON DELETE RESTRICT,
  score double precision NOT NULL CHECK (score >= 0 AND score <= 100),
  passing_grade_snapshot integer NOT NULL CHECK (passing_grade_snapshot >= 0 AND passing_grade_snapshot <= 100),
  passed boolean NOT NULL,
  attempt_number integer NOT NULL CHECK (attempt_number >= 1),
  revision integer NOT NULL DEFAULT 0 CHECK (revision >= 0),
  graded_by_user_id uuid REFERENCES identity_users(id) ON DELETE RESTRICT,
  graded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE academic_exam_result_corrections (
  id uuid PRIMARY KEY,
  result_id uuid NOT NULL REFERENCES academic_exam_results(id) ON DELETE RESTRICT,
  actor_id uuid NOT NULL REFERENCES identity_users(id) ON DELETE RESTRICT,
  old_score double precision NOT NULL,
  new_score double precision NOT NULL,
  old_passed boolean NOT NULL,
  new_passed boolean NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) > 0 AND octet_length(btrim(reason)) <= 1000),
  corrected_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE academic_exam_audit_events (
  id uuid PRIMARY KEY,
  actor_id uuid REFERENCES identity_users(id),
  request_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN (
    'exam.registration_list',
    'exam.registration_create',
    'exam.registration_cancel',
    'exam.result_record',
    'exam.result_correct',
    'exam.progress_view'
  )),
  outcome text NOT NULL CHECK (outcome IN ('success', 'denied')),
  target_id uuid,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX academic_exam_audit_time_idx
  ON academic_exam_audit_events(occurred_at DESC, id);

INSERT INTO access_permissions(id, resource, action) VALUES
  ('feafdd6c-8915-4f54-9e7a-699284f4d501', 'academic.registration-test', 'view'),
  ('feafdd6c-8915-4f54-9e7a-699284f4d502', 'academic.registration-test', 'create'),
  ('feafdd6c-8915-4f54-9e7a-699284f4d503', 'academic.registration-test', 'update')
ON CONFLICT (resource, action) DO NOTHING;

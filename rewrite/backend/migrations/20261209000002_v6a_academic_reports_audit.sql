-- V6a: Academic report audit events and idempotent permission seeds for fresh test DBs.

CREATE TABLE academic_report_audit_events (
  id uuid PRIMARY KEY,
  actor_id uuid REFERENCES identity_users(id),
  request_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN (
    'report.attendance_view',
    'report.progress_view',
    'report.homeroom_view',
    'report.student_pdf_export',
    'report.homeroom_zip_export'
  )),
  outcome text NOT NULL CHECK (outcome IN ('success', 'denied')),
  target_id uuid,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX academic_report_audit_time_idx
  ON academic_report_audit_events(occurred_at DESC, id);

INSERT INTO access_permissions(id, resource, action) VALUES
  ('feafdd6c-8915-4f54-9e7a-699284f4d601', 'report-attend', 'view'),
  ('feafdd6c-8915-4f54-9e7a-699284f4d602', 'dormitory.report', 'view')
ON CONFLICT (resource, action) DO NOTHING;

-- V6c-2: Survei & Periode (Survey periods, responses, and audit)
-- Note: Dauroh/Video is explicitly excluded per user decision (9 Dec 2026).

CREATE TABLE survey_periods (
  id uuid PRIMARY KEY,
  legacy_id text UNIQUE,
  name text NOT NULL CHECK (length(btrim(name)) > 0 AND octet_length(btrim(name)) <= 200),
  starts_at timestamptz,
  ends_at timestamptz,
  is_active boolean NOT NULL DEFAULT false,
  template jsonb NOT NULL,
  created_by_user_id uuid REFERENCES identity_users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (starts_at IS NULL OR ends_at IS NULL OR ends_at > starts_at)
);

-- At most one survey period may be active at any time.
CREATE UNIQUE INDEX survey_periods_one_active_uidx
  ON survey_periods ((true))
  WHERE is_active = true;

CREATE TABLE survey_responses (
  id uuid PRIMARY KEY,
  legacy_id text UNIQUE,
  period_id uuid NOT NULL REFERENCES survey_periods(id) ON DELETE RESTRICT,
  student_id uuid NOT NULL REFERENCES academic_students(id) ON DELETE RESTRICT,
  answers jsonb NOT NULL,
  avg_score double precision,
  nps integer CHECK (nps IS NULL OR (nps >= 0 AND nps <= 10)),
  source text NOT NULL DEFAULT 'OPERATIONAL' CHECK (source IN ('OPERATIONAL', 'LEGACY')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (period_id, student_id)
);

CREATE INDEX survey_responses_period_idx ON survey_responses (period_id, created_at DESC);
CREATE INDEX survey_responses_student_idx ON survey_responses (student_id);

CREATE TABLE survey_audit_events (
  id uuid PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid REFERENCES identity_users(id) ON DELETE RESTRICT,
  request_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN (
    'survey.period_list',
    'survey.period_create',
    'survey.period_activate',
    'survey.period_stats',
    'survey.period_comments_export',
    'survey.public_submit'
  )),
  outcome text NOT NULL CHECK (outcome IN ('success', 'denied', 'failed')),
  target_id uuid
);

CREATE INDEX survey_audit_events_occurred_idx ON survey_audit_events (occurred_at DESC, id DESC);

INSERT INTO access_permissions (id, legacy_id, resource, action, legacy_name, label)
VALUES ('a1c00002-0000-4000-8000-000000000001', NULL, 'survey', 'manage', 'survey:manage', 'Kelola Survei & Periode')
ON CONFLICT (resource, action) DO NOTHING;

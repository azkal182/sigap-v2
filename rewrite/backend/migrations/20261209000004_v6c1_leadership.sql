-- V6c-1: Kepengurusan (Leadership groups, terms, assignments, and audit)
-- Constraints:
--   1. One student may hold at most 1 leadership position per term (UNIQUE(student_id, term_id))
--   2. One leadership group may have at most 1 CHAIRMAN per term (partial unique index)

CREATE TABLE leadership_groups (
  id uuid PRIMARY KEY,
  legacy_id text UNIQUE,
  name text NOT NULL UNIQUE CHECK (length(btrim(name)) > 0 AND octet_length(btrim(name)) <= 200),
  description text CHECK (description IS NULL OR octet_length(description) <= 1000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE leadership_terms (
  id uuid PRIMARY KEY,
  legacy_id text UNIQUE,
  name text NOT NULL UNIQUE CHECK (name ~ '^\d{4}-\d{4}$'),
  start_date date NOT NULL,
  end_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (end_date > start_date)
);

CREATE INDEX leadership_terms_dates_idx ON leadership_terms (start_date DESC, end_date DESC);

CREATE TABLE leadership_assignments (
  id uuid PRIMARY KEY,
  legacy_id text UNIQUE,
  group_id uuid NOT NULL REFERENCES leadership_groups(id) ON DELETE RESTRICT,
  term_id uuid NOT NULL REFERENCES leadership_terms(id) ON DELETE RESTRICT,
  student_id uuid NOT NULL REFERENCES academic_students(id) ON DELETE RESTRICT,
  role text NOT NULL CHECK (role IN ('CHAIRMAN', 'MEMBER')),
  notes text CHECK (notes IS NULL OR octet_length(notes) <= 1000),
  source text NOT NULL DEFAULT 'OPERATIONAL' CHECK (source IN ('OPERATIONAL', 'LEGACY')),
  assigned_by_user_id uuid REFERENCES identity_users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (student_id, term_id)
);

CREATE UNIQUE INDEX leadership_assignments_one_chairman_uidx
  ON leadership_assignments (group_id, term_id)
  WHERE role = 'CHAIRMAN';

CREATE INDEX leadership_assignments_group_term_idx
  ON leadership_assignments (group_id, term_id, role, created_at);

CREATE INDEX leadership_assignments_student_idx
  ON leadership_assignments (student_id, created_at DESC);

CREATE TABLE leadership_audit_events (
  id uuid PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid REFERENCES identity_users(id) ON DELETE RESTRICT,
  request_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN (
    'leadership.group_list',
    'leadership.group_create',
    'leadership.group_update',
    'leadership.term_list',
    'leadership.term_create',
    'leadership.term_update',
    'leadership.assignment_list',
    'leadership.assignment_create',
    'leadership.assignment_delete',
    'leadership.student_history'
  )),
  outcome text NOT NULL CHECK (outcome IN ('success', 'denied', 'failed')),
  target_id uuid
);

CREATE INDEX leadership_audit_events_occurred_idx ON leadership_audit_events (occurred_at DESC, id DESC);

-- Idempotent seed of leadership permissions for fresh test/rewrite DBs.
-- Existing legacy DBs already carry these resource/action pairs and keep their UUIDs.
INSERT INTO access_permissions (id, legacy_id, resource, action, legacy_name, label)
VALUES
  ('a1c00001-0000-4000-8000-000000000001', NULL, 'leadership', 'view', 'leadership:view', 'Lihat Kepengurusan'),
  ('a1c00001-0000-4000-8000-000000000002', NULL, 'leadership.list', 'view', 'leadership.list:view', 'Lihat Daftar Kepengurusan'),
  ('a1c00001-0000-4000-8000-000000000003', NULL, 'leadership.list', 'create', 'leadership.list:create', 'Tambah Kepengurusan & Pengurus'),
  ('a1c00001-0000-4000-8000-000000000004', NULL, 'leadership.list', 'update', 'leadership.list:update', 'Ubah Kepengurusan'),
  ('a1c00001-0000-4000-8000-000000000005', NULL, 'leadership.list', 'delete', 'leadership.list:delete', 'Hapus Penugasan Pengurus'),
  ('a1c00001-0000-4000-8000-000000000006', NULL, 'leadership.term', 'view', 'leadership.term:view', 'Lihat Periode Kepengurusan'),
  ('a1c00001-0000-4000-8000-000000000007', NULL, 'leadership.term', 'create', 'leadership.term:create', 'Tambah Periode Kepengurusan'),
  ('a1c00001-0000-4000-8000-000000000008', NULL, 'leadership.term', 'update', 'leadership.term:update', 'Ubah Periode Kepengurusan')
ON CONFLICT (resource, action) DO NOTHING;

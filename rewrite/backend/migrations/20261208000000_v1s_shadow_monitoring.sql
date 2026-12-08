-- V1s: Shadow monitoring metadata, domain coverage, and monitoring access audit.
-- Metadata is strictly sanitized (no raw payloads, credentials, PII, or UKS complaints).

CREATE TABLE shadow_domain_coverage (
  domain text PRIMARY KEY CHECK (domain ~ '^[a-z][a-z0-9_]{1,40}$'),
  coverage_state text NOT NULL CHECK (coverage_state IN ('CAPTURED', 'PARTIAL', 'NOT_CAPTURED')),
  source_snapshot_id text,
  last_processed_at timestamptz,
  notes text NOT NULL DEFAULT '' CHECK (octet_length(notes) <= 500),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE shadow_executions (
  id uuid PRIMARY KEY,
  domain text NOT NULL REFERENCES shadow_domain_coverage(domain),
  event_type text NOT NULL CHECK (event_type ~ '^[a-z][a-z0-9._]{1,79}$'),
  source_snapshot_id text NOT NULL CHECK (length(btrim(source_snapshot_id)) > 0 AND octet_length(source_snapshot_id) <= 120),
  source_version text NOT NULL CHECK (length(btrim(source_version)) > 0 AND octet_length(source_version) <= 64),
  status text NOT NULL CHECK (status IN ('PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED')),
  comparison_status text NOT NULL CHECK (comparison_status IN ('MATCH', 'MISMATCH', 'UNCOMPARED', 'INTENTIONAL_DIFF')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  occurred_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  processed_at timestamptz,
  next_retry_at timestamptz,
  error_code text CHECK (error_code IS NULL OR error_code ~ '^[A-Z0-9_]{2,64}$'),
  error_summary text CHECK (error_summary IS NULL OR octet_length(error_summary) <= 240),
  compared_count integer NOT NULL DEFAULT 0 CHECK (compared_count >= 0),
  mismatch_count integer NOT NULL DEFAULT 0 CHECK (mismatch_count >= 0),
  worker_id text CHECK (worker_id IS NULL OR (length(btrim(worker_id)) > 0 AND octet_length(worker_id) <= 80)),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX shadow_executions_status_occurred_idx ON shadow_executions(status, occurred_at ASC, id ASC);
CREATE INDEX shadow_executions_domain_comp_idx ON shadow_executions(domain, comparison_status);
CREATE INDEX shadow_executions_received_idx ON shadow_executions(received_at DESC, id DESC);

CREATE TABLE shadow_monitoring_audit_events (
  id uuid PRIMARY KEY,
  actor_id uuid REFERENCES identity_users(id),
  request_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('shadow.summary', 'shadow.events_list', 'shadow.event_detail', 'shadow.event_retry')),
  outcome text NOT NULL CHECK (outcome IN ('success', 'denied')),
  target_id uuid,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX shadow_monitoring_audit_time_idx ON shadow_monitoring_audit_events(occurred_at DESC, id);

INSERT INTO access_permissions(id, resource, action)
VALUES ('feafdd6c-8915-4f54-9e7a-699284f4d201', 'shadow', 'monitor')
ON CONFLICT (resource, action) DO NOTHING;

-- Explicit initial domain coverage state: never present uncaptured domains as covered.
INSERT INTO shadow_domain_coverage(domain, coverage_state, notes) VALUES
  ('attendance', 'PARTIAL', 'Pilot perbandingan absensi sintetis dan snapshot tersedia; event live outbox legacy belum penuh.'),
  ('student', 'NOT_CAPTURED', 'Belum ada capture event live shadow untuk mutasi santri.'),
  ('academic_structure', 'NOT_CAPTURED', 'Belum ada capture event live shadow untuk struktur akademik dan penempatan.'),
  ('teaching', 'NOT_CAPTURED', 'Belum ada capture event live shadow untuk pengajar dan jadwal.'),
  ('security', 'NOT_CAPTURED', 'Domain keamanan keluar-kembali (V3) belum diimplementasikan.'),
  ('uks', 'NOT_CAPTURED', 'Domain UKS (V4) belum diimplementasikan; keluhan medis tidak pernah masuk shadow.'),
  ('exam', 'NOT_CAPTURED', 'Domain ujian dan progres SKS (V5) belum diimplementasikan.'),
  ('survey', 'NOT_CAPTURED', 'Domain survei (V6c) belum diimplementasikan.'),
  ('dauroh', 'NOT_CAPTURED', 'Domain dauroh (V6c) belum diimplementasikan.'),
  ('leadership', 'NOT_CAPTURED', 'Domain kepengurusan (V6c) belum diimplementasikan.')
ON CONFLICT (domain) DO NOTHING;

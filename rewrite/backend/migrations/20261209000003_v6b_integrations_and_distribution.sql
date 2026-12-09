-- V6b: Managed external API clients (SHA-256 hashed Bearer tokens), report
-- distribution recipients, delivery logs, audit events, and integration:manage permission.

CREATE TABLE integration_api_clients (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (length(btrim(name)) > 0 AND octet_length(btrim(name)) <= 120),
  token_prefix text NOT NULL CHECK (length(token_prefix) >= 8 AND length(token_prefix) <= 24),
  token_hash bytea NOT NULL UNIQUE,
  group_scopes text[] NOT NULL CHECK (cardinality(group_scopes) > 0 AND group_scopes <@ ARRAY['PUTRA', 'PUTRI']::text[]),
  scopes text[] NOT NULL CHECK (cardinality(scopes) > 0 AND scopes <@ ARRAY['students:read', 'attendance:read', 'progress:read', 'permits:read']::text[]),
  enabled boolean NOT NULL DEFAULT true,
  created_by_user_id uuid NOT NULL REFERENCES identity_users(id) ON DELETE RESTRICT,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE integration_report_recipients (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (length(btrim(name)) > 0 AND octet_length(btrim(name)) <= 120),
  channel text NOT NULL CHECK (channel IN ('TELEGRAM', 'WHATSAPP')),
  destination text NOT NULL CHECK (length(btrim(destination)) > 0 AND octet_length(btrim(destination)) <= 120),
  group_scope text NOT NULL CHECK (group_scope IN ('PUTRA', 'PUTRI', 'ALL')),
  active boolean NOT NULL DEFAULT true,
  created_by_user_id uuid NOT NULL REFERENCES identity_users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE integration_delivery_logs (
  id uuid PRIMARY KEY,
  recipient_id uuid NOT NULL REFERENCES integration_report_recipients(id) ON DELETE RESTRICT,
  report_type text NOT NULL CHECK (report_type IN ('DAILY_ATTENDANCE', 'MONTHLY_ACADEMIC')),
  channel text NOT NULL CHECK (channel IN ('TELEGRAM', 'WHATSAPP')),
  mode text NOT NULL CHECK (mode IN ('DRY_RUN', 'LIVE')),
  status text NOT NULL CHECK (status IN ('SIMULATED', 'SENT', 'FAILED')),
  summary text NOT NULL CHECK (octet_length(summary) <= 500),
  triggered_by_user_id uuid NOT NULL REFERENCES identity_users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX integration_delivery_logs_time_idx
  ON integration_delivery_logs(created_at DESC, id);

CREATE TABLE integration_audit_events (
  id uuid PRIMARY KEY,
  actor_id uuid REFERENCES identity_users(id),
  request_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN (
    'integration.client_list',
    'integration.client_create',
    'integration.client_revoke',
    'integration.student_lookup',
    'integration.recipient_list',
    'integration.recipient_create',
    'integration.recipient_toggle',
    'integration.dispatch',
    'integration.export_csv'
  )),
  outcome text NOT NULL CHECK (outcome IN ('success', 'denied')),
  target_id uuid,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE INDEX integration_audit_time_idx
  ON integration_audit_events(occurred_at DESC, id);

INSERT INTO access_permissions(id, resource, action) VALUES
  ('feafdd6c-8915-4f54-9e7a-699284f4d651', 'integration', 'manage')
ON CONFLICT (resource, action) DO NOTHING;

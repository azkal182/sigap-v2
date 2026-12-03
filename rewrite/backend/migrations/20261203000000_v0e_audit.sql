-- Audit permission is never granted automatically by schema migration.
INSERT INTO access_permissions(id, resource, action, label)
VALUES ('d46dc030-e2b3-4b6f-810e-764166edc715', 'audit', 'view', 'Lihat audit aktivitas');
CREATE TABLE audit_query_events (
 id uuid PRIMARY KEY,
 occurred_at timestamptz NOT NULL DEFAULT now(),
 actor_id uuid REFERENCES identity_users(id) ON DELETE RESTRICT,
 request_id uuid NOT NULL,
 action text NOT NULL CHECK (action IN ('audit.list', 'audit.detail')),
 outcome text NOT NULL CHECK (outcome IN ('success', 'denied'))
);
CREATE INDEX audit_query_events_time_idx ON audit_query_events(occurred_at DESC, id DESC);

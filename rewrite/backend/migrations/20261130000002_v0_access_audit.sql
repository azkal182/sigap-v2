-- Only metadata is retained; never store search terms or student records.
CREATE TABLE access_audit_events (
    id uuid PRIMARY KEY,
    actor_id uuid REFERENCES identity_users(id) ON DELETE RESTRICT,
    request_id uuid NOT NULL,
    action text NOT NULL CHECK (action IN ('student.list', 'student.detail')),
    outcome text NOT NULL CHECK (outcome IN ('allowed', 'denied')),
    occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX access_audit_events_actor_time_idx ON access_audit_events(actor_id, occurred_at DESC);

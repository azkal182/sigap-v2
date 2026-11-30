-- A0 identity foundation. Legacy imports are separate and must resolve collisions.
CREATE TABLE identity_roles (
    id uuid PRIMARY KEY,
    legacy_id text UNIQUE,
    name text NOT NULL UNIQUE,
    legacy_can_edit boolean
);
CREATE TABLE identity_users (
    id uuid PRIMARY KEY,
    legacy_id text UNIQUE,
    legacy_role_id text,
    role_id uuid REFERENCES identity_roles(id) ON DELETE RESTRICT,
    username text NOT NULL UNIQUE CHECK (length(username) BETWEEN 1 AND 255),
    display_name text NOT NULL,
    password_hash text NOT NULL,
    must_change_credentials boolean NOT NULL DEFAULT false,
    enabled boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);
-- Defense in depth only: full Unicode collision reconciliation is required before import.
CREATE UNIQUE INDEX identity_users_enabled_name_guard ON identity_users (lower(btrim(username))) WHERE enabled;
-- Do not allow activation while any matching account remains, including disabled
-- accounts. Serialize concurrent inserts/activations for the same normalized key.
CREATE FUNCTION identity_guard_username_collision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(lower(btrim(NEW.username)), 0));
    IF EXISTS (
        SELECT 1 FROM identity_users u
        WHERE u.id <> NEW.id AND lower(btrim(u.username)) = lower(btrim(NEW.username))
          AND (NEW.enabled OR u.enabled)
    ) THEN
        RAISE EXCEPTION 'Username collision requires reconciliation';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER identity_users_collision_guard BEFORE INSERT OR UPDATE OF username, enabled ON identity_users
FOR EACH ROW EXECUTE FUNCTION identity_guard_username_collision();

CREATE TABLE identity_sessions (
    id uuid PRIMARY KEY,
    user_id uuid NOT NULL REFERENCES identity_users(id) ON DELETE RESTRICT,
    token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
    csrf_hash bytea NOT NULL CHECK (octet_length(csrf_hash) = 32),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    CHECK (expires_at > created_at)
);
CREATE INDEX identity_sessions_user_idx ON identity_sessions (user_id);
CREATE INDEX identity_sessions_expiry_idx ON identity_sessions (expires_at);

CREATE TABLE identity_login_limits (
    key_hash bytea PRIMARY KEY CHECK (octet_length(key_hash) = 32),
    window_start timestamptz NOT NULL,
    attempts integer NOT NULL CHECK (attempts >= 0)
);

CREATE TABLE identity_audit_events (
    id uuid PRIMARY KEY,
    occurred_at timestamptz NOT NULL DEFAULT now(),
    actor_id uuid REFERENCES identity_users(id) ON DELETE RESTRICT,
    action text NOT NULL CHECK (action IN ('login', 'logout', 'session_denied', 'password_change')),
    outcome text NOT NULL CHECK (outcome IN ('success', 'denied')),
    request_id uuid NOT NULL
);

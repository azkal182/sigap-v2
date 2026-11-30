\set ON_ERROR_STOP on
-- Run only against an isolated rewrite test DB containing a verified staging
-- schema legacy_import. Never run against production or the legacy source.
-- Preserve source ID and hash, generate UUID once, and fail on drift. All
-- imported accounts remain disabled pending collision/access reconciliation.
BEGIN;
DO $$
BEGIN
    IF current_database() NOT IN ('sigap_test', 'sigap_rewrite_dev') THEN
        RAISE EXCEPTION 'Unexpected database name for A0 staging';
    END IF;
END $$;
INSERT INTO identity_roles (id, legacy_id, name, legacy_can_edit)
SELECT gen_random_uuid(), r.id, r.name, r."canEdit" FROM legacy_import."Role" r
ON CONFLICT (legacy_id) DO NOTHING;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM legacy_import."Role" s LEFT JOIN identity_roles t ON t.legacy_id = s.id
        WHERE t.id IS NULL OR ROW(t.name, t.legacy_can_edit) IS DISTINCT FROM ROW(s.name, s."canEdit")) THEN
        RAISE EXCEPTION 'Legacy role reconciliation failed; transaction rolled back';
    END IF;
    IF EXISTS (SELECT 1 FROM legacy_import."User" u LEFT JOIN identity_roles r ON r.legacy_id = u."roleId" WHERE r.id IS NULL) THEN
        RAISE EXCEPTION 'Missing legacy role; transaction rolled back';
    END IF;
END $$;
INSERT INTO identity_users (id, legacy_id, legacy_role_id, role_id, username, display_name, password_hash, must_change_credentials, enabled)
SELECT gen_random_uuid(), u.id, u."roleId", r.id, u.username, u.name, u.password, u."mustChangeCredentials", false
FROM legacy_import."User" AS u
JOIN identity_roles r ON r.legacy_id = u."roleId"
ON CONFLICT (legacy_id) DO NOTHING;
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM legacy_import."User" s
        LEFT JOIN identity_users t ON t.legacy_id = s.id
        LEFT JOIN identity_roles r ON r.legacy_id = s."roleId"
        WHERE t.id IS NULL OR ROW(t.legacy_role_id, t.role_id, t.username, t.display_name, t.password_hash, t.must_change_credentials)
            IS DISTINCT FROM ROW(s."roleId", r.id, s.username, s.name, s.password, s."mustChangeCredentials")
    ) THEN
        RAISE EXCEPTION 'Legacy user reconciliation failed; transaction rolled back';
    END IF;
END $$;
COMMIT;

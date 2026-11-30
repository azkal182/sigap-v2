\set ON_ERROR_STOP on
-- Disposable test DB only. This is NOT an activation or cutover script.
-- Candidate simulation checks only identity constraints; role permissions and
-- access scopes still require reconciliation and authorization before cutover.
BEGIN;
DO $$
BEGIN
  IF current_database() <> 'sigap_test' OR EXISTS (SELECT 1 FROM identity_users WHERE enabled) THEN
    RAISE EXCEPTION 'Unexpected test database or non-empty active users';
  END IF;
END $$;
UPDATE identity_users u SET enabled = true
WHERE u.legacy_id IS NOT NULL
  AND u.role_id IS NOT NULL
  AND octet_length(u.username) <= 255
  AND octet_length(u.username) = char_length(u.username)
  AND u.password_hash ~ '^\$2[aby]\$(0[4-9]|1[0-4])\$[./A-Za-z0-9]{53}$'
  AND NOT EXISTS (
    SELECT 1 FROM identity_users other
    WHERE other.id <> u.id AND lower(btrim(other.username)) = lower(btrim(u.username))
  );
SELECT 'activation_simulation', count(*) FILTER (WHERE enabled), count(*) FILTER (WHERE NOT enabled)
FROM identity_users;
ROLLBACK;

\set ON_ERROR_STOP on
-- Local preview only. The launcher must verify Compose labels, localhost port,
-- take a recoverable backup, and rehearse on an isolated clone before execution.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0));
DO $$ BEGIN
 IF current_database() NOT IN ('sigap_test','sigap_rewrite_dev') AND current_database() IS DISTINCT FROM NULLIF(current_setting('sigap.authorized_target_db', true), '') THEN RAISE EXCEPTION 'Unexpected target'; END IF;
 IF (SELECT count(*) FROM identity_roles WHERE name='PENGAJAR')<>1 OR (SELECT count(*) FROM access_permissions WHERE resource='attendance' AND action IN ('view','create'))<>2 THEN RAISE EXCEPTION 'Teacher role or permissions ambiguous'; END IF;
 IF EXISTS(SELECT 1 FROM academic_teachers t JOIN identity_users u ON u.id=t.user_id LEFT JOIN identity_roles r ON r.id=u.role_id WHERE t.active AND r.name IS DISTINCT FROM 'PENGAJAR') THEN RAISE EXCEPTION 'Active teacher role needs reconciliation'; END IF;
END $$;
WITH added AS (
 INSERT INTO access_role_permissions(role_id,permission_id)
 SELECT r.id,p.id FROM identity_roles r CROSS JOIN access_permissions p
 WHERE r.name='PENGAJAR' AND p.resource='attendance' AND p.action IN ('view','create')
 ON CONFLICT DO NOTHING RETURNING role_id
)
INSERT INTO access_admin_audit_events(id,actor_id,request_id,action,target_id,details,outcome)
SELECT gen_random_uuid(),NULL,gen_random_uuid(),'role.update',role_id,'{"operation":"local-v1-teacher-permission-mapping"}'::jsonb,'success' FROM added GROUP BY role_id;
COMMIT;

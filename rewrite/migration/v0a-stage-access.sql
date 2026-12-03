\set ON_ERROR_STOP on
-- Isolated testing only; legacy_import must point to a verified copy.
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'sigap_test' THEN RAISE EXCEPTION 'Unexpected target for isolated V0a staging'; END IF;
END $$;
INSERT INTO access_permissions(id,legacy_id,resource,action,legacy_name,label)
 SELECT gen_random_uuid(),id,resource,action,name,label FROM legacy_import."Permission" ON CONFLICT(legacy_id) DO NOTHING;
INSERT INTO academic_dormitories(id,legacy_id,name,group_scope)
 SELECT gen_random_uuid(),id,name,gender::text FROM legacy_import."Dormitory" WHERE gender::text IN ('PUTRA','PUTRI') ON CONFLICT(legacy_id) DO NOTHING;
INSERT INTO access_role_permissions(role_id,permission_id)
 SELECT r.id,p.id FROM legacy_import."RolePermission" s JOIN identity_roles r ON r.legacy_id=s."roleId" JOIN access_permissions p ON p.legacy_id=s.permission_id ON CONFLICT DO NOTHING;
INSERT INTO access_user_overrides(user_id,permission_id,allow)
 SELECT u.id,p.id,s.allow FROM legacy_import."UserPermission" s JOIN identity_users u ON u.legacy_id=s."userId" JOIN access_permissions p ON p.legacy_id=s.permission_id ON CONFLICT DO NOTHING;
INSERT INTO access_role_dormitories(role_id,dormitory_id)
 SELECT r.id,d.id FROM legacy_import.role_dormitory s JOIN identity_roles r ON r.legacy_id=s."roleId" JOIN academic_dormitories d ON d.legacy_id=s.dormitory_id ON CONFLICT DO NOTHING;
INSERT INTO access_user_dormitories(user_id,dormitory_id)
 SELECT u.id,d.id FROM legacy_import."UserDormitory" s JOIN identity_users u ON u.legacy_id=s."userId" JOIN academic_dormitories d ON d.legacy_id=s.dormitory_id ON CONFLICT DO NOTHING;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM legacy_import."Permission" s LEFT JOIN access_permissions t ON t.legacy_id=s.id WHERE t.id IS NULL OR ROW(t.resource,t.action,t.legacy_name,t.label) IS DISTINCT FROM ROW(s.resource,s.action,s.name,s.label)) THEN RAISE EXCEPTION 'permission mismatch'; END IF;
 IF EXISTS (SELECT 1 FROM legacy_import."Dormitory" s LEFT JOIN academic_dormitories t ON t.legacy_id=s.id WHERE t.id IS NULL OR ROW(t.name,t.group_scope) IS DISTINCT FROM ROW(s.name,s.gender::text)) THEN RAISE EXCEPTION 'dormitory mapping unresolved'; END IF;
 IF EXISTS ((SELECT s."roleId",s.permission_id FROM legacy_import."RolePermission" s) EXCEPT (SELECT r.legacy_id,p.legacy_id FROM access_role_permissions t JOIN identity_roles r ON r.id=t.role_id JOIN access_permissions p ON p.id=t.permission_id)) OR (SELECT count(*) FROM legacy_import."RolePermission")<>(SELECT count(*) FROM access_role_permissions) THEN RAISE EXCEPTION 'role permission mismatch'; END IF;
 IF EXISTS ((SELECT s."userId",s.permission_id,s.allow FROM legacy_import."UserPermission" s) EXCEPT (SELECT u.legacy_id,p.legacy_id,t.allow FROM access_user_overrides t JOIN identity_users u ON u.id=t.user_id JOIN access_permissions p ON p.id=t.permission_id)) OR (SELECT count(*) FROM legacy_import."UserPermission")<>(SELECT count(*) FROM access_user_overrides) THEN RAISE EXCEPTION 'user permission mismatch'; END IF;
 IF EXISTS ((SELECT s."roleId",s.dormitory_id FROM legacy_import.role_dormitory s) EXCEPT (SELECT r.legacy_id,d.legacy_id FROM access_role_dormitories t JOIN identity_roles r ON r.id=t.role_id JOIN academic_dormitories d ON d.id=t.dormitory_id)) OR (SELECT count(*) FROM legacy_import.role_dormitory)<>(SELECT count(*) FROM access_role_dormitories) THEN RAISE EXCEPTION 'role dormitory mismatch'; END IF;
 IF EXISTS ((SELECT s."userId",s.dormitory_id FROM legacy_import."UserDormitory" s) EXCEPT (SELECT u.legacy_id,d.legacy_id FROM access_user_dormitories t JOIN identity_users u ON u.id=t.user_id JOIN academic_dormitories d ON d.id=t.dormitory_id)) OR (SELECT count(*) FROM legacy_import."UserDormitory")<>(SELECT count(*) FROM access_user_dormitories) THEN RAISE EXCEPTION 'user dormitory mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM identity_users WHERE enabled) OR EXISTS(SELECT 1 FROM access_user_groups) THEN RAISE EXCEPTION 'unsafe activation or inferred group'; END IF;
END $$;
COMMIT;

\set ON_ERROR_STOP on
-- Disposable environment only. Hashes are sensitive and must never be printed.
BEGIN;
SET LOCAL client_min_messages = warning;
CREATE TABLE IF NOT EXISTS rehearsal_target.access_roles (
 id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE, name text NOT NULL, can_edit boolean
);
CREATE TABLE IF NOT EXISTS rehearsal_target.access_permissions (
 id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE, resource text NOT NULL, action text NOT NULL, name text NOT NULL, label text
);
CREATE TABLE IF NOT EXISTS rehearsal_target.access_users (
 id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE, name text NOT NULL, username text NOT NULL,
 password_hash text NOT NULL, role_id uuid NOT NULL REFERENCES rehearsal_target.access_roles(id), must_change_credentials boolean NOT NULL
);
CREATE TABLE IF NOT EXISTS rehearsal_target.access_role_permissions (
 role_id uuid NOT NULL REFERENCES rehearsal_target.access_roles(id), permission_id uuid NOT NULL REFERENCES rehearsal_target.access_permissions(id),
 PRIMARY KEY(role_id,permission_id)
);
CREATE TABLE IF NOT EXISTS rehearsal_target.access_user_permissions (
 user_id uuid NOT NULL REFERENCES rehearsal_target.access_users(id), permission_id uuid NOT NULL REFERENCES rehearsal_target.access_permissions(id),
 allow boolean NOT NULL, PRIMARY KEY(user_id,permission_id)
);
CREATE TABLE IF NOT EXISTS rehearsal_target.access_user_dormitories (
 user_id uuid NOT NULL REFERENCES rehearsal_target.access_users(id), dormitory_id uuid NOT NULL REFERENCES rehearsal_target.dormitory_refs(id),
 PRIMARY KEY(user_id,dormitory_id)
);
CREATE TABLE IF NOT EXISTS rehearsal_target.access_role_dormitories (
 role_id uuid NOT NULL REFERENCES rehearsal_target.access_roles(id), dormitory_id uuid NOT NULL REFERENCES rehearsal_target.dormitory_refs(id),
 PRIMARY KEY(role_id,dormitory_id)
);

INSERT INTO rehearsal_target.access_roles
SELECT rehearsal_target.uuid_for('Role',id),id,name,"canEdit" FROM public."Role" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.access_permissions
SELECT rehearsal_target.uuid_for('Permission',id),id,resource,action,name,label FROM public."Permission" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.access_users
SELECT rehearsal_target.uuid_for('User',id),id,name,username,password,rehearsal_target.uuid_for('Role',"roleId"),"mustChangeCredentials"
FROM public."User" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.access_role_permissions
SELECT rehearsal_target.uuid_for('Role',"roleId"),rehearsal_target.uuid_for('Permission',permission_id)
FROM public."RolePermission" ON CONFLICT DO NOTHING;
INSERT INTO rehearsal_target.access_user_permissions
SELECT rehearsal_target.uuid_for('User',"userId"),rehearsal_target.uuid_for('Permission',permission_id),allow
FROM public."UserPermission" ON CONFLICT DO NOTHING;
INSERT INTO rehearsal_target.access_user_dormitories
SELECT rehearsal_target.uuid_for('User',"userId"),rehearsal_target.uuid_for('Dormitory',dormitory_id)
FROM public."UserDormitory" ON CONFLICT DO NOTHING;
INSERT INTO rehearsal_target.access_role_dormitories
SELECT rehearsal_target.uuid_for('Role',"roleId"),rehearsal_target.uuid_for('Dormitory',dormitory_id)
FROM public.role_dormitory ON CONFLICT DO NOTHING;

CREATE TEMP TABLE access_checks (domain text NOT NULL, mismatches bigint NOT NULL) ON COMMIT DROP;
INSERT INTO access_checks
SELECT 'roles',count(*) FROM public."Role" s FULL JOIN rehearsal_target.access_roles t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.name,t.can_edit)
 IS DISTINCT FROM ROW(rehearsal_target.uuid_for('Role',s.id),s.name,s."canEdit")
UNION ALL
SELECT 'permissions',count(*) FROM public."Permission" s FULL JOIN rehearsal_target.access_permissions t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.resource,t.action,t.name,t.label)
 IS DISTINCT FROM ROW(rehearsal_target.uuid_for('Permission',s.id),s.resource,s.action,s.name,s.label)
UNION ALL
SELECT 'users',count(*) FROM public."User" s FULL JOIN rehearsal_target.access_users t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.name,t.username,t.password_hash,t.role_id,t.must_change_credentials)
 IS DISTINCT FROM ROW(rehearsal_target.uuid_for('User',s.id),s.name,s.username,s.password,rehearsal_target.uuid_for('Role',s."roleId"),s."mustChangeCredentials")
UNION ALL
SELECT 'role_permissions',count(*) FROM public."RolePermission" s FULL JOIN rehearsal_target.access_role_permissions t
 ON t.role_id=rehearsal_target.uuid_for('Role',s."roleId") AND t.permission_id=rehearsal_target.uuid_for('Permission',s.permission_id)
WHERE s."roleId" IS NULL OR t.role_id IS NULL
UNION ALL
SELECT 'user_permissions',count(*) FROM public."UserPermission" s FULL JOIN rehearsal_target.access_user_permissions t
 ON t.user_id=rehearsal_target.uuid_for('User',s."userId") AND t.permission_id=rehearsal_target.uuid_for('Permission',s.permission_id)
WHERE s."userId" IS NULL OR t.user_id IS NULL OR t.allow IS DISTINCT FROM s.allow
UNION ALL
SELECT 'user_dormitories',count(*) FROM public."UserDormitory" s FULL JOIN rehearsal_target.access_user_dormitories t
 ON t.user_id=rehearsal_target.uuid_for('User',s."userId") AND t.dormitory_id=rehearsal_target.uuid_for('Dormitory',s.dormitory_id)
WHERE s."userId" IS NULL OR t.user_id IS NULL
UNION ALL
SELECT 'role_dormitories',count(*) FROM public.role_dormitory s FULL JOIN rehearsal_target.access_role_dormitories t
 ON t.role_id=rehearsal_target.uuid_for('Role',s."roleId") AND t.dormitory_id=rehearsal_target.uuid_for('Dormitory',s.dormitory_id)
WHERE s."roleId" IS NULL OR t.role_id IS NULL;

DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM access_checks WHERE mismatches <> 0) THEN RAISE EXCEPTION 'access reconciliation failed'; END IF;
END $$;
SELECT 'access_'||domain||'_mismatches',mismatches FROM access_checks ORDER BY domain;
SELECT 'access_roles',count(*) FROM rehearsal_target.access_roles
UNION ALL SELECT 'access_permissions',count(*) FROM rehearsal_target.access_permissions
UNION ALL SELECT 'access_users',count(*) FROM rehearsal_target.access_users
UNION ALL SELECT 'access_role_permissions',count(*) FROM rehearsal_target.access_role_permissions
UNION ALL SELECT 'access_user_permissions',count(*) FROM rehearsal_target.access_user_permissions
UNION ALL SELECT 'access_user_dormitories',count(*) FROM rehearsal_target.access_user_dormitories
UNION ALL SELECT 'access_role_dormitories',count(*) FROM rehearsal_target.access_role_dormitories
UNION ALL SELECT 'access_normalized_username_conflict_groups',count(*) FROM (
 SELECT lower(btrim(username)) FROM rehearsal_target.access_users GROUP BY 1 HAVING count(*)>1
) duplicate_usernames;
COMMIT;

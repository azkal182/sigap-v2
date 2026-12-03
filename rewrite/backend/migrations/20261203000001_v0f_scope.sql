-- Transition current assignments without inferring user groups or granting full scope.
-- Historical provenance is kept separately from active grants.
ALTER TABLE identity_users ADD COLUMN all_dormitories boolean NOT NULL DEFAULT false;
CREATE TABLE access_scope_transition_grants (
    user_id uuid NOT NULL REFERENCES identity_users(id) ON DELETE RESTRICT,
    dormitory_id uuid NOT NULL REFERENCES academic_dormitories(id) ON DELETE RESTRICT,
    source text NOT NULL CHECK (source IN ('user', 'role')),
    source_role_id uuid,
    active_before boolean NOT NULL,
    captured_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, dormitory_id, source)
);
CREATE TABLE access_scope_legacy_role_grants (
    role_id uuid NOT NULL,
    dormitory_id uuid NOT NULL REFERENCES academic_dormitories(id) ON DELETE RESTRICT,
    PRIMARY KEY(role_id,dormitory_id)
);
INSERT INTO access_scope_legacy_role_grants(role_id,dormitory_id) SELECT role_id,dormitory_id FROM access_role_dormitories;
CREATE TABLE access_scope_review (
    user_id uuid NOT NULL REFERENCES identity_users(id) ON DELETE RESTRICT,
    dormitory_id uuid NOT NULL REFERENCES academic_dormitories(id) ON DELETE RESTRICT,
    reason text NOT NULL CHECK (reason IN ('GROUP_NOT_ASSIGNED')),
    resolved_at timestamptz,
    resolved_by uuid REFERENCES identity_users(id) ON DELETE RESTRICT,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, dormitory_id)
);
INSERT INTO access_scope_transition_grants(user_id,dormitory_id,source,source_role_id,active_before)
SELECT u.id,d.id,'user',NULL,EXISTS(SELECT 1 FROM access_user_groups g WHERE g.user_id=u.id AND g.group_scope=d.group_scope)
FROM access_user_dormitories a JOIN identity_users u ON u.id=a.user_id JOIN academic_dormitories d ON d.id=a.dormitory_id
UNION ALL
SELECT u.id,d.id,'role',u.role_id,EXISTS(SELECT 1 FROM access_user_groups g WHERE g.user_id=u.id AND g.group_scope=d.group_scope)
FROM identity_users u JOIN access_role_dormitories a ON a.role_id=u.role_id JOIN academic_dormitories d ON d.id=a.dormitory_id;
INSERT INTO access_scope_review(user_id,dormitory_id,reason)
SELECT DISTINCT user_id,dormitory_id,'GROUP_NOT_ASSIGNED' FROM access_scope_transition_grants WHERE NOT active_before;
DELETE FROM access_user_dormitories;
INSERT INTO access_user_dormitories(user_id,dormitory_id)
SELECT DISTINCT user_id,dormitory_id FROM access_scope_transition_grants WHERE active_before;
DELETE FROM access_role_dormitories;
CREATE OR REPLACE FUNCTION access_effective_dormitories(account uuid)
RETURNS TABLE(dormitory_id uuid) LANGUAGE sql STABLE AS $$
 SELECT ud.dormitory_id FROM access_user_dormitories ud WHERE ud.user_id=account
 UNION
 SELECT d.id FROM identity_users u CROSS JOIN academic_dormitories d WHERE u.id=account AND u.all_dormitories
$$;
-- A full-scope actor may administer full-scope targets; enumeration of current
-- dormitories alone is insufficient authority to grant access to future ones.
CREATE OR REPLACE FUNCTION access_is_user_within_authority(actor uuid, target uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM identity_users WHERE id=actor AND enabled)
 AND EXISTS(SELECT 1 FROM identity_users WHERE id=target)
 AND NOT EXISTS(SELECT 1 FROM identity_users t JOIN identity_users a ON a.id=actor WHERE t.id=target AND t.all_dormitories AND NOT a.all_dormitories)
 AND NOT EXISTS ((SELECT permission_id FROM access_effective_permissions(target)) EXCEPT (SELECT permission_id FROM access_effective_permissions(actor)))
 AND NOT EXISTS ((SELECT rp.permission_id FROM identity_users u JOIN access_role_permissions rp ON rp.role_id=u.role_id WHERE u.id=target UNION SELECT permission_id FROM access_user_overrides WHERE user_id=target) EXCEPT (SELECT permission_id FROM access_effective_permissions(actor)))
 AND NOT EXISTS ((SELECT dormitory_id FROM access_effective_dormitories(target)) EXCEPT (SELECT dormitory_id FROM access_manageable_dormitories(actor)))
 AND NOT EXISTS ((SELECT group_scope FROM access_user_groups WHERE user_id=target) EXCEPT (SELECT group_scope FROM access_user_groups WHERE user_id=actor))
$$;
UPDATE identity_sessions SET revoked_at=now() WHERE revoked_at IS NULL;

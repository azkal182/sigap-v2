-- Preserve legacy display metadata for permission reconciliation.
ALTER TABLE access_permissions ADD COLUMN legacy_name text, ADD COLUMN label text;

-- Security administration is audited separately from telemetry; no credentials or payloads.
CREATE TABLE access_admin_audit_events (
    id uuid PRIMARY KEY,
    occurred_at timestamptz NOT NULL DEFAULT now(),
    actor_id uuid REFERENCES identity_users(id) ON DELETE RESTRICT,
    request_id uuid NOT NULL,
    action text NOT NULL CHECK (action IN (
        'access.me', 'user.list', 'user.detail', 'user.create', 'user.update', 'user.access',
        'user.password_reset', 'role.list', 'role.detail', 'role.create', 'role.update',
        'role.delete', 'permission.list', 'dormitory.list'
    )),
    target_id uuid,
    details jsonb NOT NULL DEFAULT '{}'::jsonb,
    outcome text NOT NULL CHECK (outcome IN ('success', 'denied'))
);
CREATE INDEX access_admin_audit_actor_time_idx ON access_admin_audit_events(actor_id, occurred_at DESC);

-- A user cannot be administered unless all their effective privileges and scopes
-- are a subset of the actor's. Callers must also check the operation permission
-- and hold appropriate locks while making changes.
CREATE FUNCTION access_effective_permissions(account uuid)
RETURNS TABLE(permission_id uuid) LANGUAGE sql STABLE AS $$
 SELECT p.id FROM identity_users u CROSS JOIN access_permissions p
 WHERE u.id = account AND COALESCE(
   (SELECT o.allow FROM access_user_overrides o WHERE o.user_id=u.id AND o.permission_id=p.id),
   EXISTS (SELECT 1 FROM access_role_permissions rp WHERE rp.role_id=u.role_id AND rp.permission_id=p.id)
 )
$$;
CREATE FUNCTION access_effective_dormitories(account uuid)
RETURNS TABLE(dormitory_id uuid) LANGUAGE sql STABLE AS $$
 SELECT ud.dormitory_id FROM access_user_dormitories ud WHERE ud.user_id=account
 UNION
 SELECT rd.dormitory_id FROM identity_users u JOIN access_role_dormitories rd ON rd.role_id=u.role_id WHERE u.id=account
$$;
-- A dormitory is manageable only when both dormitory and gender scopes match.
CREATE FUNCTION access_manageable_dormitories(account uuid)
RETURNS TABLE(dormitory_id uuid) LANGUAGE sql STABLE AS $$
 SELECT d.id FROM academic_dormitories d
 WHERE d.id IN (SELECT dormitory_id FROM access_effective_dormitories(account))
 AND d.group_scope IN (SELECT group_scope FROM access_user_groups WHERE user_id=account)
$$;
CREATE FUNCTION access_is_user_within_authority(actor uuid, target uuid)
RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT EXISTS(SELECT 1 FROM identity_users WHERE id=actor AND enabled)
 AND EXISTS(SELECT 1 FROM identity_users WHERE id=target)
 AND NOT EXISTS (
   (SELECT permission_id FROM access_effective_permissions(target))
   EXCEPT (SELECT permission_id FROM access_effective_permissions(actor))
 )
 -- Include dormant role grants and explicit deny overrides. Otherwise an
 -- administrator could clear a deny or reassign a role they cannot manage.
 AND NOT EXISTS (
   (SELECT rp.permission_id FROM identity_users u JOIN access_role_permissions rp ON rp.role_id=u.role_id WHERE u.id=target
    UNION SELECT permission_id FROM access_user_overrides WHERE user_id=target)
   EXCEPT (SELECT permission_id FROM access_effective_permissions(actor))
 )
 AND NOT EXISTS (
   (SELECT dormitory_id FROM access_effective_dormitories(target))
   EXCEPT (SELECT dormitory_id FROM access_manageable_dormitories(actor))
 )
 AND NOT EXISTS (
   (SELECT group_scope FROM access_user_groups WHERE user_id=target)
   EXCEPT (SELECT group_scope FROM access_user_groups WHERE user_id=actor)
 )
$$;

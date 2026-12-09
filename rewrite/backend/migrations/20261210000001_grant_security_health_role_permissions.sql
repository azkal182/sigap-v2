-- Grant operational security.gate and health.visit permissions to KEAMANAN and KESEHATAN roles
-- when those roles exist (idempotent; correction permissions remain separately assignable via /admin/roles).

INSERT INTO access_role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM identity_roles r
JOIN access_permissions p
  ON (
    r.name = 'KEAMANAN'
    AND p.resource = 'security.gate'
    AND p.action IN ('view', 'record')
  )
  OR (
    r.name = 'KESEHATAN'
    AND p.resource = 'health.visit'
    AND p.action IN ('view', 'record')
  )
ON CONFLICT (role_id, permission_id) DO NOTHING;

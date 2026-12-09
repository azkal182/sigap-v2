-- V5: Dedicated permission for correcting already-saved exam results.
-- Not auto-granted to legacy roles; granted explicitly by admin.

INSERT INTO access_permissions(id, resource, action) VALUES
  ('feafdd6c-8915-4f54-9e7a-699284f4d504', 'academic.registration-test', 'correct')
ON CONFLICT (resource, action) DO NOTHING;

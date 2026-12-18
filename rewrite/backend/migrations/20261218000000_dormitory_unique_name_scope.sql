-- Enforce unique dormitory names (case-insensitive, trimmed) within each group scope.
CREATE UNIQUE INDEX IF NOT EXISTS academic_dormitories_group_name_uidx
    ON academic_dormitories (group_scope, lower(btrim(name)));

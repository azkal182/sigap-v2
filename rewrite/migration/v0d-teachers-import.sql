\set ON_ERROR_STOP on
-- Requires an isolated legacy_v0d staging schema populated by a future guarded
-- launcher. This is not an initial importer and must not run against production.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sigap-v0d-teachers-import', 0));
DO $$ BEGIN
    IF current_database() NOT IN ('sigap_test', 'sigap_rewrite_dev')
       AND current_database() IS DISTINCT FROM NULLIF(current_setting('sigap.authorized_target_db', true), '') THEN
        RAISE EXCEPTION 'Unexpected migration target';
    END IF;
    IF EXISTS (
        SELECT 1 FROM legacy_v0d.teachers l
        LEFT JOIN identity_users u ON u.legacy_id = l.user_id
        WHERE u.id IS NULL
    ) OR EXISTS (
        SELECT 1 FROM legacy_v0d.teacher_dormitories l
        LEFT JOIN legacy_v0d.teachers t ON t.id = l.teacher_id
        LEFT JOIN academic_dormitories d ON d.legacy_id = l.dormitory_id
        WHERE t.id IS NULL OR d.id IS NULL
    ) THEN
        RAISE EXCEPTION 'Unresolved teacher or dormitory references';
    END IF;
END $$;

CREATE TEMP TABLE v0d_teacher_sources (
    entity_type text NOT NULL, legacy_key text NOT NULL, source_values jsonb NOT NULL,
    PRIMARY KEY(entity_type, legacy_key)
) ON COMMIT DROP;
INSERT INTO v0d_teacher_sources
SELECT 'teacher', id, to_jsonb(t) FROM legacy_v0d.teachers t;
INSERT INTO v0d_teacher_sources
SELECT 'teacher_dormitory', jsonb_build_array(teacher_id, dormitory_id)::text, to_jsonb(d)
FROM legacy_v0d.teacher_dormitories d;

DO $$ BEGIN
    IF EXISTS (
        SELECT 1 FROM v0d_teacher_sources src
        JOIN academic_teacher_legacy_snapshots previous USING (entity_type, legacy_key)
        WHERE previous.source_values IS DISTINCT FROM src.source_values
    ) OR EXISTS (
        SELECT 1 FROM academic_teacher_legacy_snapshots previous
        LEFT JOIN v0d_teacher_sources src USING (entity_type, legacy_key)
        WHERE src.legacy_key IS NULL
    ) OR EXISTS (
        SELECT 1 FROM legacy_v0d.teachers src
        JOIN academic_teachers target ON target.legacy_id = src.id
        LEFT JOIN academic_teacher_legacy_snapshots previous
          ON previous.entity_type = 'teacher' AND previous.legacy_key = src.id
        WHERE previous.legacy_key IS NULL
    ) OR EXISTS (
        SELECT 1 FROM academic_teacher_legacy_snapshots previous
        LEFT JOIN academic_teachers target ON target.legacy_id = previous.legacy_key
        WHERE previous.entity_type = 'teacher' AND target.id IS NULL
    ) THEN
        RAISE EXCEPTION 'Teacher source drift or untracked target detected';
    END IF;
END $$;

INSERT INTO academic_teachers(id, legacy_id, user_id, name, active, legacy_deleted_at, legacy_salary_grade)
SELECT gen_random_uuid(), src.id, u.id, src.name, src.active, src.deleted_at, src.salary_grade
FROM legacy_v0d.teachers src JOIN identity_users u ON u.legacy_id = src.user_id
WHERE NOT EXISTS (SELECT 1 FROM academic_teacher_legacy_snapshots prev
                  WHERE prev.entity_type = 'teacher' AND prev.legacy_key = src.id);

INSERT INTO academic_teacher_dormitories(teacher_id, dormitory_id)
SELECT t.id, d.id FROM legacy_v0d.teacher_dormitories src
JOIN academic_teachers t ON t.legacy_id = src.teacher_id
JOIN academic_dormitories d ON d.legacy_id = src.dormitory_id
WHERE NOT EXISTS (SELECT 1 FROM academic_teacher_legacy_snapshots prev
                  WHERE prev.entity_type = 'teacher_dormitory'
                    AND prev.legacy_key = jsonb_build_array(src.teacher_id, src.dormitory_id)::text);

INSERT INTO academic_teacher_legacy_snapshots
SELECT * FROM v0d_teacher_sources ON CONFLICT (entity_type, legacy_key) DO NOTHING;
COMMIT;

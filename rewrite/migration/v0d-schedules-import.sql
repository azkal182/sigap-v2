\set ON_ERROR_STOP on
-- The guarded launcher is responsible for source and target verification.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sigap-v0d-schedules-import', 0));
DO $$ BEGIN
 IF current_database() NOT IN ('sigap_test','sigap_rewrite_dev') AND current_database() IS DISTINCT FROM NULLIF(current_setting('sigap.authorized_target_db', true), '') THEN RAISE EXCEPTION 'Unexpected target'; END IF;
 IF EXISTS (SELECT 1 FROM legacy_v0d.slots x LEFT JOIN academic_dormitories d ON d.legacy_id=x.dormitory_id WHERE d.id IS NULL OR x.start_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' OR x.end_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' OR x.start_time>=x.end_time)
 OR EXISTS (SELECT 1 FROM legacy_v0d.schedules s LEFT JOIN academic_classes c ON c.legacy_id=s.class_id LEFT JOIN academic_subjects j ON j.legacy_id=s.subject_id LEFT JOIN academic_teachers t ON t.legacy_id=s.teacher_id LEFT JOIN legacy_v0d.slots x ON x.id=s.slot_id LEFT JOIN academic_dormitories d ON d.legacy_id=x.dormitory_id WHERE c.id IS NULL OR j.id IS NULL OR t.id IS NULL OR x.id IS NULL OR d.id IS NULL OR s.day_of_week NOT BETWEEN 0 AND 6) THEN
  RAISE EXCEPTION 'Unresolved schedule references or invalid slot/day';
 END IF;
END $$;
CREATE TEMP TABLE v0d_schedule_sources(entity_type text NOT NULL,legacy_key text NOT NULL,source_values jsonb NOT NULL,PRIMARY KEY(entity_type,legacy_key)) ON COMMIT DROP;
INSERT INTO v0d_schedule_sources SELECT 'slot',id,to_jsonb(x) FROM legacy_v0d.slots x;
INSERT INTO v0d_schedule_sources SELECT 'schedule',id,to_jsonb(x) FROM legacy_v0d.schedules x;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM v0d_schedule_sources src JOIN academic_schedule_legacy_snapshots prev USING(entity_type,legacy_key) WHERE src.source_values IS DISTINCT FROM prev.source_values)
 OR EXISTS(SELECT 1 FROM academic_schedule_legacy_snapshots prev LEFT JOIN v0d_schedule_sources src USING(entity_type,legacy_key) WHERE src.legacy_key IS NULL)
 OR EXISTS(SELECT 1 FROM legacy_v0d.slots src JOIN academic_schedule_slots target ON target.legacy_id=src.id LEFT JOIN academic_schedule_legacy_snapshots prev ON prev.entity_type='slot' AND prev.legacy_key=src.id WHERE prev.legacy_key IS NULL)
 OR EXISTS(SELECT 1 FROM legacy_v0d.schedules src JOIN academic_schedule_versions target ON target.legacy_id=src.id LEFT JOIN academic_schedule_legacy_snapshots prev ON prev.entity_type='schedule' AND prev.legacy_key=src.id WHERE prev.legacy_key IS NULL)
 OR EXISTS(SELECT 1 FROM academic_schedule_legacy_snapshots prev LEFT JOIN academic_schedule_slots target ON target.legacy_id=prev.legacy_key WHERE prev.entity_type='slot' AND target.id IS NULL)
 OR EXISTS(SELECT 1 FROM academic_schedule_legacy_snapshots prev LEFT JOIN academic_schedule_versions target ON target.legacy_id=prev.legacy_key WHERE prev.entity_type='schedule' AND target.id IS NULL)
 THEN RAISE EXCEPTION 'Schedule source drift or untracked target detected'; END IF;
END $$;
INSERT INTO academic_schedule_slots(id,legacy_id,dormitory_id,slot_number,start_time,end_time)
SELECT gen_random_uuid(),src.id,d.id,src.slot_number,src.start_time::time,src.end_time::time FROM legacy_v0d.slots src JOIN academic_dormitories d ON d.legacy_id=src.dormitory_id
WHERE NOT EXISTS(SELECT 1 FROM academic_schedule_legacy_snapshots prev WHERE prev.entity_type='slot' AND prev.legacy_key=src.id);
INSERT INTO academic_schedule_versions(id,legacy_id,class_id,subject_id,teacher_id,slot_id,day_of_week,active,valid_from,valid_to,time_basis)
SELECT gen_random_uuid(),src.id,c.id,j.id,t.id,x.id,src.day_of_week,src.active,src.valid_from,src.valid_to,'LEGACY_UTC'
FROM legacy_v0d.schedules src JOIN academic_classes c ON c.legacy_id=src.class_id JOIN academic_subjects j ON j.legacy_id=src.subject_id JOIN academic_teachers t ON t.legacy_id=src.teacher_id JOIN academic_schedule_slots x ON x.legacy_id=src.slot_id
WHERE NOT EXISTS(SELECT 1 FROM academic_schedule_legacy_snapshots prev WHERE prev.entity_type='schedule' AND prev.legacy_key=src.id);
INSERT INTO academic_schedule_legacy_snapshots SELECT * FROM v0d_schedule_sources ON CONFLICT(entity_type,legacy_key) DO NOTHING;
COMMIT;

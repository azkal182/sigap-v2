\set ON_ERROR_STOP on
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sigap-v0c-structure-import',0));
SELECT set_config('sigap.v0c_source_sha', :'source_sha256', true);
DO $$ BEGIN
 IF current_database() NOT IN ('sigap_test','sigap_rewrite_dev') AND current_database() IS DISTINCT FROM NULLIF(current_setting('sigap.authorized_target_db', true), '') THEN RAISE EXCEPTION 'Unexpected migration target'; END IF;
 IF EXISTS(SELECT 1 FROM legacy_v0c."Dormitory" l LEFT JOIN academic_dormitories d ON d.legacy_id=l.id WHERE d.id IS NULL)
 OR EXISTS(SELECT 1 FROM legacy_v0c."Track" l LEFT JOIN academic_tracks t ON t.legacy_id=l.id WHERE t.id IS NULL)
 OR EXISTS(SELECT 1 FROM legacy_v0c."Class" l LEFT JOIN academic_classes c ON c.legacy_id=l.id WHERE c.id IS NULL)
 OR EXISTS(SELECT 1 FROM legacy_v0c."Subject" l LEFT JOIN academic_tracks t ON t.legacy_id=l."trackId" WHERE t.id IS NULL)
 OR EXISTS(SELECT 1 FROM legacy_v0c."Sks" l LEFT JOIN academic_tracks t ON t.legacy_id=l."trackId" WHERE l."trackId" IS NOT NULL AND t.id IS NULL)
 OR EXISTS(SELECT 1 FROM legacy_v0c."DormitoryTrack" l LEFT JOIN academic_dormitories d ON d.legacy_id=l."dormitoryId" LEFT JOIN academic_tracks t ON t.legacy_id=l."trackId" WHERE d.id IS NULL OR t.id IS NULL) THEN RAISE EXCEPTION 'Unresolved structure references'; END IF;
END $$;
CREATE TEMP TABLE source_snapshots(entity_type text NOT NULL,legacy_key text NOT NULL,source_values jsonb NOT NULL,PRIMARY KEY(entity_type,legacy_key)) ON COMMIT DROP;
INSERT INTO source_snapshots SELECT 'dormitory',id,to_jsonb(l) FROM legacy_v0c."Dormitory" l;
INSERT INTO source_snapshots SELECT 'track',id,to_jsonb(l) FROM legacy_v0c."Track" l;
INSERT INTO source_snapshots SELECT 'class',id,to_jsonb(l) FROM legacy_v0c."Class" l;
INSERT INTO source_snapshots SELECT 'subject',id,to_jsonb(l) FROM legacy_v0c."Subject" l;
INSERT INTO source_snapshots SELECT 'sks',id,to_jsonb(l) FROM legacy_v0c."Sks" l;
INSERT INTO source_snapshots SELECT 'dormitory_track',jsonb_build_array(l."dormitoryId",l."trackId")::text,to_jsonb(l) FROM legacy_v0c."DormitoryTrack" l;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM source_snapshots l JOIN academic_structure_legacy_snapshots s USING(entity_type,legacy_key) WHERE s.source_values IS DISTINCT FROM l.source_values)
 OR EXISTS(SELECT 1 FROM academic_structure_import_runs r WHERE r.source_sha256=current_setting('sigap.v0c_source_sha',true) AND (r.subject_count<>(SELECT count(*) FROM legacy_v0c."Subject") OR r.sks_count<>(SELECT count(*) FROM legacy_v0c."Sks") OR r.dormitory_track_count<>(SELECT count(*) FROM legacy_v0c."DormitoryTrack"))) THEN RAISE EXCEPTION 'Legacy structure drift detected'; END IF;
 IF EXISTS(SELECT 1 FROM legacy_v0c."Dormitory" l JOIN academic_dormitories d ON d.legacy_id=l.id WHERE d.level IS NOT NULL AND NOT EXISTS(SELECT 1 FROM academic_structure_legacy_snapshots s WHERE s.entity_type='dormitory' AND s.legacy_key=l.id))
 OR EXISTS(SELECT 1 FROM legacy_v0c."Track" l JOIN academic_tracks t ON t.legacy_id=l.id WHERE (t.level IS NOT NULL OR t.target_days IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM academic_structure_legacy_snapshots s WHERE s.entity_type='track' AND s.legacy_key=l.id))
 OR EXISTS(SELECT 1 FROM legacy_v0c."Class" l JOIN academic_classes c ON c.legacy_id=l.id LEFT JOIN academic_tracks t ON t.legacy_id=l."trackId" LEFT JOIN academic_dormitories d ON d.legacy_id=l."dormitoryId" WHERE (c.active IS NOT NULL OR c.teacher_name IS NOT NULL OR c.track_id IS DISTINCT FROM t.id OR c.dormitory_id IS DISTINCT FROM d.id) AND NOT EXISTS(SELECT 1 FROM academic_structure_legacy_snapshots s WHERE s.entity_type='class' AND s.legacy_key=l.id))
 OR EXISTS(SELECT 1 FROM legacy_v0c."Subject" l JOIN academic_subjects t ON t.legacy_id=l.id WHERE NOT EXISTS(SELECT 1 FROM academic_structure_legacy_snapshots s WHERE s.entity_type='subject' AND s.legacy_key=l.id))
 OR EXISTS(SELECT 1 FROM legacy_v0c."Sks" l JOIN academic_sks_versions t ON t.legacy_id=l.id WHERE NOT EXISTS(SELECT 1 FROM academic_structure_legacy_snapshots s WHERE s.entity_type='sks' AND s.legacy_key=l.id))
 OR EXISTS(SELECT 1 FROM legacy_v0c."DormitoryTrack" l JOIN academic_dormitories d ON d.legacy_id=l."dormitoryId" JOIN academic_tracks t ON t.legacy_id=l."trackId" JOIN academic_dormitory_tracks dt ON dt.dormitory_id=d.id AND dt.track_id=t.id WHERE NOT EXISTS(SELECT 1 FROM academic_structure_legacy_snapshots s WHERE s.entity_type='dormitory_track' AND s.legacy_key=jsonb_build_array(l."dormitoryId",l."trackId")::text)) THEN RAISE EXCEPTION 'Target contains unmapped changes'; END IF;
END $$;
UPDATE academic_dormitories d SET level=l.level FROM legacy_v0c."Dormitory" l WHERE d.legacy_id=l.id AND NOT EXISTS(SELECT 1 FROM academic_structure_legacy_snapshots s WHERE s.entity_type='dormitory' AND s.legacy_key=l.id);
UPDATE academic_tracks t SET level=l.level,target_days=l."targetDays" FROM legacy_v0c."Track" l WHERE t.legacy_id=l.id AND NOT EXISTS(SELECT 1 FROM academic_structure_legacy_snapshots s WHERE s.entity_type='track' AND s.legacy_key=l.id);
UPDATE academic_classes c SET active=l.active,teacher_name=l.teacher FROM legacy_v0c."Class" l WHERE c.legacy_id=l.id AND NOT EXISTS(SELECT 1 FROM academic_structure_legacy_snapshots s WHERE s.entity_type='class' AND s.legacy_key=l.id);
INSERT INTO academic_dormitory_tracks(dormitory_id,track_id,level) SELECT d.id,t.id,l.level FROM legacy_v0c."DormitoryTrack" l JOIN academic_dormitories d ON d.legacy_id=l."dormitoryId" JOIN academic_tracks t ON t.legacy_id=l."trackId" WHERE NOT EXISTS(SELECT 1 FROM academic_structure_legacy_snapshots s WHERE s.entity_type='dormitory_track' AND s.legacy_key=jsonb_build_array(l."dormitoryId",l."trackId")::text) ON CONFLICT DO NOTHING;
INSERT INTO academic_subjects(id,legacy_id,track_id,name,source_created_at,source_updated_at) SELECT gen_random_uuid(),l.id,t.id,l.name,l."createdAt",l."updatedAt" FROM legacy_v0c."Subject" l JOIN academic_tracks t ON t.legacy_id=l."trackId" WHERE NOT EXISTS(SELECT 1 FROM academic_structure_legacy_snapshots s WHERE s.entity_type='subject' AND s.legacy_key=l.id) ON CONFLICT(legacy_id) DO NOTHING;
INSERT INTO academic_sks_versions(id,legacy_id,track_id,name,sks_key,passing_grade,valid_from,valid_to,deleted_at,deleted_time_basis,time_basis) SELECT gen_random_uuid(),l.id,t.id,l.name,l."sksKey",l."passingGrade",(l."validFrom" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Jakarta',CASE WHEN l."validTo" IS NULL THEN NULL ELSE (l."validTo" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Jakarta' END,CASE WHEN l."deletedAt" IS NULL THEN NULL ELSE (l."deletedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Jakarta' END,CASE WHEN l."deletedAt" IS NULL THEN NULL ELSE 'ASIA_JAKARTA' END,'ASIA_JAKARTA' FROM legacy_v0c."Sks" l LEFT JOIN academic_tracks t ON t.legacy_id=l."trackId" WHERE NOT EXISTS(SELECT 1 FROM academic_structure_legacy_snapshots s WHERE s.entity_type='sks' AND s.legacy_key=l.id) ON CONFLICT(legacy_id) DO NOTHING;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM legacy_v0c."Subject" l LEFT JOIN academic_subjects t ON t.legacy_id=l.id WHERE t.id IS NULL AND NOT EXISTS(SELECT 1 FROM academic_structure_legacy_snapshots s WHERE s.entity_type='subject' AND s.legacy_key=l.id))
 OR EXISTS(SELECT 1 FROM legacy_v0c."Sks" l LEFT JOIN academic_sks_versions t ON t.legacy_id=l.id WHERE t.id IS NULL AND NOT EXISTS(SELECT 1 FROM academic_structure_legacy_snapshots s WHERE s.entity_type='sks' AND s.legacy_key=l.id))
 OR EXISTS(SELECT 1 FROM legacy_v0c."DormitoryTrack" l JOIN academic_dormitories d ON d.legacy_id=l."dormitoryId" JOIN academic_tracks t ON t.legacy_id=l."trackId" LEFT JOIN academic_dormitory_tracks p ON p.dormitory_id=d.id AND p.track_id=t.id WHERE p.dormitory_id IS NULL AND NOT EXISTS(SELECT 1 FROM academic_structure_legacy_snapshots s WHERE s.entity_type='dormitory_track' AND s.legacy_key=jsonb_build_array(l."dormitoryId",l."trackId")::text)) THEN RAISE EXCEPTION 'Structure target reconciliation failed'; END IF;
END $$;
INSERT INTO academic_structure_legacy_snapshots SELECT * FROM source_snapshots ON CONFLICT DO NOTHING;
INSERT INTO academic_structure_import_runs(source_sha256,subject_count,sks_count,dormitory_track_count) SELECT :'source_sha256',(SELECT count(*) FROM legacy_v0c."Subject"),(SELECT count(*) FROM legacy_v0c."Sks"),(SELECT count(*) FROM legacy_v0c."DormitoryTrack") ON CONFLICT(source_sha256) DO NOTHING;
COMMIT;

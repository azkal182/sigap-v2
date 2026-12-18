\set ON_ERROR_STOP on
BEGIN;
SELECT set_config('sigap.v0b_source_sha', :'source_sha256', true);
SELECT pg_advisory_xact_lock(hashtextextended('sigap-v0b-history-import',0));
DO $$ BEGIN
 IF current_database() NOT IN ('sigap_test','sigap_rewrite_dev') AND current_database() IS DISTINCT FROM NULLIF(current_setting('sigap.authorized_target_db', true), '') THEN RAISE EXCEPTION 'Unexpected migration target'; END IF;
 IF EXISTS(SELECT 1 FROM legacy_v0b."Student" l LEFT JOIN academic_students s ON s.legacy_id=l.id WHERE s.id IS NULL) THEN RAISE EXCEPTION 'Unresolved legacy students'; END IF;
 IF EXISTS(SELECT 1 FROM legacy_v0b."History" h LEFT JOIN academic_students s ON s.legacy_id=h."studentId" LEFT JOIN academic_classes c ON c.legacy_id=h."classId" WHERE s.id IS NULL OR c.id IS NULL)
 OR EXISTS(SELECT 1 FROM legacy_v0b."DormitoryHistory" h LEFT JOIN academic_students s ON s.legacy_id=h."studentId" LEFT JOIN academic_dormitories d ON d.legacy_id=h."dormitoryId" WHERE s.id IS NULL OR d.id IS NULL) THEN RAISE EXCEPTION 'Unresolved legacy history references'; END IF;
END $$;
-- Do not hide a row that has changed since the original import. Abort and reconcile manually.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM legacy_v0b."ExcludedStudent" l JOIN academic_students s ON s.legacy_id=l.id WHERE ROW(s.nis,s.external_member_id,s.name,s.group_scope,s.status,s.dormitory_id,s.class_id) IS DISTINCT FROM ROW(l.nis,l.id_anggota,l.name,l.gender,l.status,NULL::uuid,NULL::uuid)) THEN RAISE EXCEPTION 'Excluded preview student changed; reconciliation required'; END IF;
END $$;
INSERT INTO academic_migration_excluded_students(student_id,reason)
SELECT s.id,'NO_DORMITORY_OR_HISTORY' FROM legacy_v0b."ExcludedStudent" l JOIN academic_students s ON s.legacy_id=l.id ON CONFLICT(student_id) DO NOTHING;
INSERT INTO academic_student_class_history(id,legacy_id,student_id,class_id,start_at,end_at,end_time_basis,source_end_at,source_status,status,score,class_name_snapshot,teacher_name_snapshot,dormitory_name_snapshot,track_name_snapshot,source_created_at,source_updated_at,time_basis)
SELECT gen_random_uuid(),h.id,s.id,c.id,h."startDate",h."endDate",CASE WHEN h."endDate" IS NULL THEN NULL ELSE 'LEGACY_UNKNOWN' END,h."endDate",h.status,h.status,h.score,h."classNameAtThatTime",h."classTeacherAtThatTime",h."dormNameAtThatTime",h."trackNameAtThatTime",h."createdAt",h."updatedAt",'LEGACY_UNKNOWN'
FROM legacy_v0b."History" h JOIN academic_students s ON s.legacy_id=h."studentId" JOIN academic_classes c ON c.legacy_id=h."classId"
ON CONFLICT(legacy_id) DO NOTHING;
INSERT INTO academic_student_dormitory_history(id,legacy_id,student_id,dormitory_id,start_at,end_at,end_time_basis,source_end_at,source_status,status,dormitory_name_snapshot,source_created_at,source_updated_at,time_basis)
SELECT gen_random_uuid(),h.id,s.id,d.id,h."startDate",h."endDate",CASE WHEN h."endDate" IS NULL THEN NULL ELSE 'LEGACY_UNKNOWN' END,h."endDate",h.status,h.status,h."dormNameAtThatTime",h."createdAt",h."updatedAt",'LEGACY_UNKNOWN'
FROM legacy_v0b."DormitoryHistory" h JOIN academic_students s ON s.legacy_id=h."studentId" JOIN academic_dormitories d ON d.legacy_id=h."dormitoryId"
ON CONFLICT(legacy_id) DO NOTHING;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM legacy_v0b."History" h JOIN academic_students s ON s.legacy_id=h."studentId" JOIN academic_classes c ON c.legacy_id=h."classId" LEFT JOIN academic_student_class_history t ON t.legacy_id=h.id WHERE t.id IS NULL OR ROW(t.student_id,t.class_id,t.start_at,t.source_end_at,t.source_status,t.score,t.class_name_snapshot,t.teacher_name_snapshot,t.dormitory_name_snapshot,t.track_name_snapshot,t.source_created_at,t.source_updated_at,t.time_basis) IS DISTINCT FROM ROW(s.id,c.id,h."startDate",h."endDate",h.status,h.score,h."classNameAtThatTime",h."classTeacherAtThatTime",h."dormNameAtThatTime",h."trackNameAtThatTime",h."createdAt",h."updatedAt",'LEGACY_UNKNOWN'::text)) THEN RAISE EXCEPTION 'Class history drift detected'; END IF;
 IF EXISTS(SELECT 1 FROM legacy_v0b."DormitoryHistory" h JOIN academic_students s ON s.legacy_id=h."studentId" JOIN academic_dormitories d ON d.legacy_id=h."dormitoryId" LEFT JOIN academic_student_dormitory_history t ON t.legacy_id=h.id WHERE t.id IS NULL OR ROW(t.student_id,t.dormitory_id,t.start_at,t.source_end_at,t.source_status,t.dormitory_name_snapshot,t.source_created_at,t.source_updated_at,t.time_basis) IS DISTINCT FROM ROW(s.id,d.id,h."startDate",h."endDate",h.status,h."dormNameAtThatTime",h."createdAt",h."updatedAt",'LEGACY_UNKNOWN'::text)) THEN RAISE EXCEPTION 'Dormitory history drift detected'; END IF;
END $$;
INSERT INTO academic_legacy_student_exit(student_id,legacy_student_id,exit_at,exit_reason,exit_notes)
SELECT s.id,l.id,l."exitDate",l."exitReason",l."exitNotes" FROM legacy_v0b."Student" l JOIN academic_students s ON s.legacy_id=l.id
WHERE l."exitDate" IS NOT NULL OR l."exitReason" IS NOT NULL OR l."exitNotes" IS NOT NULL
ON CONFLICT(legacy_student_id) DO NOTHING;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM legacy_v0b."Student" l JOIN academic_students s ON s.legacy_id=l.id LEFT JOIN academic_legacy_student_exit t ON t.legacy_student_id=l.id WHERE (l."exitDate" IS NOT NULL OR l."exitReason" IS NOT NULL OR l."exitNotes" IS NOT NULL) AND (t.student_id IS NULL OR ROW(t.student_id,t.exit_at,t.exit_reason,t.exit_notes) IS DISTINCT FROM ROW(s.id,l."exitDate",l."exitReason",l."exitNotes"))) THEN RAISE EXCEPTION 'Legacy exit drift detected'; END IF;
END $$;
INSERT INTO academic_history_import_runs(source_sha256,class_count,dormitory_count)
SELECT :'source_sha256', (SELECT count(*) FROM legacy_v0b."History"), (SELECT count(*) FROM legacy_v0b."DormitoryHistory") ON CONFLICT(source_sha256) DO NOTHING;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM academic_history_import_runs WHERE source_sha256=current_setting('sigap.v0b_source_sha',true) AND (class_count<>(SELECT count(*) FROM legacy_v0b."History") OR dormitory_count<>(SELECT count(*) FROM legacy_v0b."DormitoryHistory"))) THEN RAISE EXCEPTION 'Import count drift'; END IF;
END $$;
COMMIT;

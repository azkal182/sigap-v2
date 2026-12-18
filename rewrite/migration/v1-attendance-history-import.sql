\set ON_ERROR_STOP on
-- Execute only on a verified isolated test or authorized preview target after
-- staging the explicitly eligible source rows into legacy_v1. The launcher and
-- classification of excluded students must be provided before operational use.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sigap-v1-history-import', 0));
DO $$ BEGIN
 IF current_database() NOT IN ('sigap_test','sigap_rewrite_dev') AND current_database() IS DISTINCT FROM NULLIF(current_setting('sigap.authorized_target_db', true), '') THEN RAISE EXCEPTION 'Unexpected target'; END IF;
 IF EXISTS (SELECT 1 FROM legacy_v1."Absence" a LEFT JOIN academic_students s ON s.legacy_id=a."studentId" LEFT JOIN academic_schedule_versions v ON v.legacy_id=a."scheduleId" LEFT JOIN academic_teachers t ON t.legacy_id=a."filledByTeacherId" WHERE s.id IS NULL OR EXISTS (SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id=s.id) OR v.id IS NULL OR (a."filledByTeacherId" IS NOT NULL AND t.id IS NULL)) OR
 EXISTS (SELECT 1 FROM legacy_v1."TeacherAbsence" a LEFT JOIN academic_teachers t ON t.legacy_id=a."teacherId" LEFT JOIN academic_schedule_versions v ON v.legacy_id=a."scheduleId" WHERE t.id IS NULL OR v.id IS NULL) THEN
  RAISE EXCEPTION 'Attendance history references unresolved';
 END IF;
END $$;
CREATE TEMP TABLE v1_sources(source_type text NOT NULL, legacy_id text NOT NULL, source_values jsonb NOT NULL, PRIMARY KEY(source_type,legacy_id)) ON COMMIT DROP;
INSERT INTO v1_sources SELECT 'student_attendance',id,to_jsonb(a) FROM legacy_v1."Absence" a;
INSERT INTO v1_sources SELECT 'teacher_attendance',id,to_jsonb(a) FROM legacy_v1."TeacherAbsence" a;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM v1_sources s JOIN academic_legacy_attendance_import_snapshots p USING(source_type,legacy_id) WHERE s.source_values IS DISTINCT FROM p.source_values)
 OR EXISTS (SELECT 1 FROM academic_legacy_attendance_import_snapshots p LEFT JOIN v1_sources s USING(source_type,legacy_id) WHERE s.legacy_id IS NULL)
 OR EXISTS (SELECT 1 FROM v1_sources s JOIN academic_legacy_attendance_records a ON a.legacy_id=s.legacy_id LEFT JOIN academic_legacy_attendance_import_snapshots p ON p.source_type=s.source_type AND p.legacy_id=s.legacy_id WHERE s.source_type='student_attendance' AND p.legacy_id IS NULL)
 OR EXISTS (SELECT 1 FROM v1_sources s JOIN academic_legacy_teacher_attendance_records a ON a.legacy_id=s.legacy_id LEFT JOIN academic_legacy_attendance_import_snapshots p ON p.source_type=s.source_type AND p.legacy_id=s.legacy_id WHERE s.source_type='teacher_attendance' AND p.legacy_id IS NULL)
 OR EXISTS (SELECT 1 FROM academic_legacy_attendance_import_snapshots p LEFT JOIN academic_legacy_attendance_records a ON a.legacy_id=p.legacy_id WHERE p.source_type='student_attendance' AND a.id IS NULL)
 OR EXISTS (SELECT 1 FROM academic_legacy_attendance_import_snapshots p LEFT JOIN academic_legacy_teacher_attendance_records a ON a.legacy_id=p.legacy_id WHERE p.source_type='teacher_attendance' AND a.id IS NULL)
 THEN RAISE EXCEPTION 'Attendance history source drift or untracked target'; END IF;
END $$;
INSERT INTO academic_legacy_attendance_records(id,legacy_id,student_id,schedule_id,filled_by_teacher_id,source_date,source_date_key,status,auto_from_permit,note,source_created_at,source_updated_at)
SELECT gen_random_uuid(),a.id,s.id,v.id,t.id,a.date,a."absentDate",a.status,a."autoFromPermit",a.note,a."createdAt",a."updatedAt"
FROM legacy_v1."Absence" a JOIN academic_students s ON s.legacy_id=a."studentId" JOIN academic_schedule_versions v ON v.legacy_id=a."scheduleId" LEFT JOIN academic_teachers t ON t.legacy_id=a."filledByTeacherId"
WHERE NOT EXISTS (SELECT 1 FROM academic_legacy_attendance_import_snapshots p WHERE p.source_type='student_attendance' AND p.legacy_id=a.id);
DO $$ BEGIN
 IF EXISTS (
  SELECT 1 FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'academic_legacy_teacher_attendance_records' AND column_name = 'source_status'
 ) THEN
  INSERT INTO academic_legacy_teacher_attendance_records(id,legacy_id,teacher_id,schedule_id,source_date,source_date_key,status,source_status,note,source_created_at,source_updated_at)
  SELECT gen_random_uuid(),a.id,t.id,v.id,a.date,a."dateKey",a.status,a.status,a.note,a."createdAt",a."updatedAt"
  FROM legacy_v1."TeacherAbsence" a JOIN academic_teachers t ON t.legacy_id=a."teacherId" JOIN academic_schedule_versions v ON v.legacy_id=a."scheduleId"
  WHERE NOT EXISTS (SELECT 1 FROM academic_legacy_attendance_import_snapshots p WHERE p.source_type='teacher_attendance' AND p.legacy_id=a.id);
 ELSE
  INSERT INTO academic_legacy_teacher_attendance_records(id,legacy_id,teacher_id,schedule_id,source_date,source_date_key,status,note,source_created_at,source_updated_at)
  SELECT gen_random_uuid(),a.id,t.id,v.id,a.date,a."dateKey",a.status,a.note,a."createdAt",a."updatedAt"
  FROM legacy_v1."TeacherAbsence" a JOIN academic_teachers t ON t.legacy_id=a."teacherId" JOIN academic_schedule_versions v ON v.legacy_id=a."scheduleId"
  WHERE NOT EXISTS (SELECT 1 FROM academic_legacy_attendance_import_snapshots p WHERE p.source_type='teacher_attendance' AND p.legacy_id=a.id);
 END IF;
END $$;
-- Compare every field for newly inserted rows. Existing targets may have been
-- edited after a prior import; the immutable source snapshot detects drift.
DO $$ BEGIN
 IF EXISTS (
  SELECT 1 FROM legacy_v1."Absence" a
  JOIN academic_students s ON s.legacy_id=a."studentId"
  JOIN academic_schedule_versions v ON v.legacy_id=a."scheduleId"
  LEFT JOIN academic_teachers t ON t.legacy_id=a."filledByTeacherId"
  LEFT JOIN academic_legacy_attendance_records x ON x.legacy_id=a.id
  WHERE NOT EXISTS (SELECT 1 FROM academic_legacy_attendance_import_snapshots p WHERE p.source_type='student_attendance' AND p.legacy_id=a.id)
   AND (x.id IS NULL OR ROW(x.student_id,x.schedule_id,x.filled_by_teacher_id,x.source_date,x.source_date_key,x.status,x.auto_from_permit,x.note,x.source_created_at,x.source_updated_at)
     IS DISTINCT FROM ROW(s.id,v.id,t.id,a.date,a."absentDate",a.status,a."autoFromPermit",a.note,a."createdAt",a."updatedAt"))
 ) OR EXISTS (
  SELECT 1 FROM legacy_v1."TeacherAbsence" a
  JOIN academic_teachers t ON t.legacy_id=a."teacherId"
  JOIN academic_schedule_versions v ON v.legacy_id=a."scheduleId"
  LEFT JOIN academic_legacy_teacher_attendance_records x ON x.legacy_id=a.id
  WHERE NOT EXISTS (SELECT 1 FROM academic_legacy_attendance_import_snapshots p WHERE p.source_type='teacher_attendance' AND p.legacy_id=a.id)
   AND (x.id IS NULL OR ROW(x.teacher_id,x.schedule_id,x.source_date,x.source_date_key,x.status,x.note,x.source_created_at,x.source_updated_at)
     IS DISTINCT FROM ROW(t.id,v.id,a.date,a."dateKey",a.status,a.note,a."createdAt",a."updatedAt"))
 ) THEN RAISE EXCEPTION 'Attendance history field reconciliation failed'; END IF;
END $$;
INSERT INTO academic_legacy_attendance_import_snapshots SELECT * FROM v1_sources ON CONFLICT(source_type,legacy_id) DO NOTHING;
COMMIT;

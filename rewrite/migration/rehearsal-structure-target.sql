\set ON_ERROR_STOP on
-- Disposable test schema only. Unresolved timestamps, role policies and legacy text are retained.
BEGIN;
SET LOCAL client_min_messages = warning;
CREATE TABLE IF NOT EXISTS rehearsal_target.structure_teachers (
 id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE, name text NOT NULL, active boolean NOT NULL, deleted_at timestamp,
 created_at timestamp NOT NULL, updated_at timestamp NOT NULL, phone text, salary_grade text,
 user_id uuid NOT NULL REFERENCES rehearsal_target.access_users(id),
 substitute_id uuid REFERENCES rehearsal_target.structure_teachers(id) DEFERRABLE INITIALLY DEFERRED
);
CREATE TABLE IF NOT EXISTS rehearsal_target.structure_dormitories (
 id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE, name text NOT NULL, level integer NOT NULL,
 gender text, created_at timestamp NOT NULL, updated_at timestamp NOT NULL
);
CREATE TABLE IF NOT EXISTS rehearsal_target.structure_classes (
 id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE, name text NOT NULL, teacher_text text NOT NULL,
 track_id uuid NOT NULL REFERENCES rehearsal_target.tracks(id), dormitory_id uuid NOT NULL REFERENCES rehearsal_target.structure_dormitories(id),
 teacher_id uuid REFERENCES rehearsal_target.structure_teachers(id), active boolean, created_at timestamp NOT NULL, updated_at timestamp NOT NULL
);
CREATE TABLE IF NOT EXISTS rehearsal_target.structure_slots (
 id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE, slot_number integer NOT NULL, start_time text NOT NULL, end_time text NOT NULL,
 dormitory_id uuid NOT NULL REFERENCES rehearsal_target.structure_dormitories(id), created_at timestamp NOT NULL, updated_at timestamp NOT NULL
);
CREATE TABLE IF NOT EXISTS rehearsal_target.structure_teacher_dormitories (
 teacher_id uuid NOT NULL REFERENCES rehearsal_target.structure_teachers(id), dormitory_id uuid NOT NULL REFERENCES rehearsal_target.structure_dormitories(id), PRIMARY KEY (teacher_id,dormitory_id)
);
CREATE TABLE IF NOT EXISTS rehearsal_target.structure_dormitory_tracks (
 dormitory_id uuid NOT NULL REFERENCES rehearsal_target.structure_dormitories(id), track_id uuid NOT NULL REFERENCES rehearsal_target.tracks(id), level integer NOT NULL,
 PRIMARY KEY (dormitory_id,track_id)
);
CREATE TABLE IF NOT EXISTS rehearsal_target.structure_teacher_subject_classes (
 id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE, teacher_id uuid NOT NULL REFERENCES rehearsal_target.structure_teachers(id),
 subject_id uuid NOT NULL REFERENCES rehearsal_target.subjects(id), class_id uuid NOT NULL REFERENCES rehearsal_target.structure_classes(id), created_at timestamp NOT NULL
);
INSERT INTO rehearsal_target.structure_teachers
SELECT rehearsal_target.uuid_for('Teacher',id),id,name,active,"deletedAt","createdAt","updatedAt","phoneWhatsapp","salaryGrade"::text,
 rehearsal_target.uuid_for('User',"userId"),rehearsal_target.uuid_for('Teacher',"substituteTeacherId") FROM public."Teacher" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.structure_dormitories
SELECT rehearsal_target.uuid_for('Dormitory',id),id,name,level,gender::text,"createdAt","updatedAt" FROM public."Dormitory" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.structure_classes
SELECT rehearsal_target.uuid_for('Class',id),id,name,teacher,rehearsal_target.uuid_for('Track',"trackId"),
 rehearsal_target.uuid_for('Dormitory',"dormitoryId"),rehearsal_target.uuid_for('Teacher',"teacherId"),active,"createdAt","updatedAt" FROM public."Class" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.structure_slots
SELECT rehearsal_target.uuid_for('ScheduleSlot',id),id,slot,"startTime","endTime",rehearsal_target.uuid_for('Dormitory',"dormitoryId"),"createdAt","updatedAt" FROM public."ScheduleSlot" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.structure_teacher_dormitories
SELECT rehearsal_target.uuid_for('Teacher',"teacherId"),rehearsal_target.uuid_for('Dormitory',"dormitoryId") FROM public."TeacherDormitory" ON CONFLICT DO NOTHING;
INSERT INTO rehearsal_target.structure_dormitory_tracks
SELECT rehearsal_target.uuid_for('Dormitory',"dormitoryId"),rehearsal_target.uuid_for('Track',"trackId"),level FROM public."DormitoryTrack" ON CONFLICT DO NOTHING;
INSERT INTO rehearsal_target.structure_teacher_subject_classes
SELECT rehearsal_target.uuid_for('TeacherSubjectClass',id),id,rehearsal_target.uuid_for('Teacher',"teacherId"),
 rehearsal_target.uuid_for('Subject',"subjectId"),rehearsal_target.uuid_for('Class',"classId"),"createdAt" FROM public."TeacherSubjectClass" ON CONFLICT (legacy_id) DO NOTHING;

CREATE TEMP TABLE structure_checks (domain text NOT NULL, mismatches bigint NOT NULL) ON COMMIT DROP;
INSERT INTO structure_checks
SELECT 'teachers',count(*) FROM public."Teacher" s FULL JOIN rehearsal_target.structure_teachers t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.name,t.active,t.deleted_at,t.created_at,t.updated_at,t.phone,t.salary_grade,t.user_id,t.substitute_id)
 IS DISTINCT FROM ROW(rehearsal_target.uuid_for('Teacher',s.id),s.name,s.active,s."deletedAt",s."createdAt",s."updatedAt",s."phoneWhatsapp",s."salaryGrade"::text,rehearsal_target.uuid_for('User',s."userId"),rehearsal_target.uuid_for('Teacher',s."substituteTeacherId"))
UNION ALL SELECT 'dormitories',count(*) FROM public."Dormitory" s FULL JOIN rehearsal_target.structure_dormitories t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.name,t.level,t.gender,t.created_at,t.updated_at)
 IS DISTINCT FROM ROW(rehearsal_target.uuid_for('Dormitory',s.id),s.name,s.level,s.gender::text,s."createdAt",s."updatedAt")
UNION ALL SELECT 'classes',count(*) FROM public."Class" s FULL JOIN rehearsal_target.structure_classes t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.name,t.teacher_text,t.track_id,t.dormitory_id,t.teacher_id,t.active,t.created_at,t.updated_at)
 IS DISTINCT FROM ROW(rehearsal_target.uuid_for('Class',s.id),s.name,s.teacher,rehearsal_target.uuid_for('Track',s."trackId"),rehearsal_target.uuid_for('Dormitory',s."dormitoryId"),rehearsal_target.uuid_for('Teacher',s."teacherId"),s.active,s."createdAt",s."updatedAt")
UNION ALL SELECT 'slots',count(*) FROM public."ScheduleSlot" s FULL JOIN rehearsal_target.structure_slots t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.slot_number,t.start_time,t.end_time,t.dormitory_id,t.created_at,t.updated_at)
 IS DISTINCT FROM ROW(rehearsal_target.uuid_for('ScheduleSlot',s.id),s.slot,s."startTime",s."endTime",rehearsal_target.uuid_for('Dormitory',s."dormitoryId"),s."createdAt",s."updatedAt")
UNION ALL SELECT 'teacher_dormitories',count(*) FROM public."TeacherDormitory" s FULL JOIN rehearsal_target.structure_teacher_dormitories t
 ON t.teacher_id=rehearsal_target.uuid_for('Teacher',s."teacherId") AND t.dormitory_id=rehearsal_target.uuid_for('Dormitory',s."dormitoryId")
WHERE s."teacherId" IS NULL OR t.teacher_id IS NULL
UNION ALL SELECT 'dormitory_tracks',count(*) FROM public."DormitoryTrack" s FULL JOIN rehearsal_target.structure_dormitory_tracks t
 ON t.dormitory_id=rehearsal_target.uuid_for('Dormitory',s."dormitoryId") AND t.track_id=rehearsal_target.uuid_for('Track',s."trackId")
WHERE s."dormitoryId" IS NULL OR t.dormitory_id IS NULL OR t.level IS DISTINCT FROM s.level
UNION ALL SELECT 'teacher_subject_classes',count(*) FROM public."TeacherSubjectClass" s FULL JOIN rehearsal_target.structure_teacher_subject_classes t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.teacher_id,t.subject_id,t.class_id,t.created_at)
 IS DISTINCT FROM ROW(rehearsal_target.uuid_for('TeacherSubjectClass',s.id),rehearsal_target.uuid_for('Teacher',s."teacherId"),rehearsal_target.uuid_for('Subject',s."subjectId"),rehearsal_target.uuid_for('Class',s."classId"),s."createdAt");
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM structure_checks WHERE mismatches <> 0) THEN RAISE EXCEPTION 'structure reconciliation failed'; END IF;
END $$;
SELECT 'structure_'||domain||'_mismatches',mismatches FROM structure_checks ORDER BY domain;
SELECT 'structure_teachers',count(*) FROM rehearsal_target.structure_teachers
UNION ALL SELECT 'structure_active_teachers_without_substitute',count(*) FROM rehearsal_target.structure_teachers WHERE active AND substitute_id IS NULL
UNION ALL SELECT 'structure_dormitories',count(*) FROM rehearsal_target.structure_dormitories
UNION ALL SELECT 'structure_classes',count(*) FROM rehearsal_target.structure_classes
UNION ALL SELECT 'structure_classes_without_teacher_id',count(*) FROM rehearsal_target.structure_classes WHERE teacher_id IS NULL
UNION ALL SELECT 'structure_slots',count(*) FROM rehearsal_target.structure_slots
UNION ALL SELECT 'structure_teacher_dormitories',count(*) FROM rehearsal_target.structure_teacher_dormitories
UNION ALL SELECT 'structure_dormitory_tracks',count(*) FROM rehearsal_target.structure_dormitory_tracks
UNION ALL SELECT 'structure_teacher_subject_classes',count(*) FROM rehearsal_target.structure_teacher_subject_classes;
COMMIT;

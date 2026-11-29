\set ON_ERROR_STOP on
-- Disposable database only. Faithful historical records, not application tables.
BEGIN;
SET LOCAL client_min_messages = warning;

CREATE TABLE IF NOT EXISTS rehearsal_target.user_refs (id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS rehearsal_target.teacher_refs (id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS rehearsal_target.dormitory_refs (id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS rehearsal_target.class_refs (id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE);
CREATE TABLE IF NOT EXISTS rehearsal_target.slot_refs (id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE);

CREATE TABLE IF NOT EXISTS rehearsal_target.schedules (
 id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE,
 class_id uuid NOT NULL REFERENCES rehearsal_target.class_refs(id),
 subject_id uuid NOT NULL REFERENCES rehearsal_target.subjects(id),
 teacher_id uuid NOT NULL REFERENCES rehearsal_target.teacher_refs(id),
 slot_id uuid NOT NULL REFERENCES rehearsal_target.slot_refs(id),
 day_of_week integer NOT NULL, active boolean NOT NULL,
 valid_from timestamp NOT NULL, valid_to timestamp, created_at timestamp NOT NULL, updated_at timestamp NOT NULL
);
CREATE TABLE IF NOT EXISTS rehearsal_target.student_enrollments (
 id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE,
 student_id uuid NOT NULL REFERENCES rehearsal_target.students(id),
 class_id uuid NOT NULL REFERENCES rehearsal_target.class_refs(id),
 start_date timestamp NOT NULL, end_date timestamp, status text NOT NULL, score integer,
 class_snapshot text, teacher_snapshot text, dorm_snapshot text, track_snapshot text,
 created_at timestamp NOT NULL, updated_at timestamp NOT NULL
);
CREATE TABLE IF NOT EXISTS rehearsal_target.dormitory_assignments (
 id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE,
 student_id uuid NOT NULL REFERENCES rehearsal_target.students(id),
 dormitory_id uuid NOT NULL REFERENCES rehearsal_target.dormitory_refs(id),
 start_date timestamp NOT NULL, end_date timestamp, status text NOT NULL, dorm_snapshot text NOT NULL,
 created_at timestamp NOT NULL, updated_at timestamp NOT NULL
);
CREATE TABLE IF NOT EXISTS rehearsal_target.absence_history (
 id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE,
 student_id uuid NOT NULL REFERENCES rehearsal_target.students(id),
 schedule_id uuid NOT NULL REFERENCES rehearsal_target.schedules(id),
 filled_by_teacher_id uuid REFERENCES rehearsal_target.teacher_refs(id),
 recorded_date timestamp NOT NULL, absent_date text NOT NULL, status text NOT NULL,
 auto_from_permit boolean NOT NULL, note text, created_at timestamp NOT NULL, updated_at timestamp NOT NULL
);
CREATE TABLE IF NOT EXISTS rehearsal_target.teacher_attendance_history (
 id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE,
 teacher_id uuid NOT NULL REFERENCES rehearsal_target.teacher_refs(id),
 schedule_id uuid NOT NULL REFERENCES rehearsal_target.schedules(id),
 recorded_date timestamp NOT NULL, date_key text NOT NULL, status text NOT NULL, note text,
 created_at timestamp NOT NULL, updated_at timestamp NOT NULL
);
CREATE TABLE IF NOT EXISTS rehearsal_target.permit_history (
 id uuid PRIMARY KEY, legacy_id text NOT NULL UNIQUE,
 student_id uuid NOT NULL REFERENCES rehearsal_target.students(id),
 created_by_user_id uuid NOT NULL REFERENCES rehearsal_target.user_refs(id),
 start_date timestamp NOT NULL, end_date timestamp, allowed_slots integer[], reason text NOT NULL, status text NOT NULL,
 created_at timestamp NOT NULL, updated_at timestamp NOT NULL
);

INSERT INTO rehearsal_target.user_refs SELECT rehearsal_target.uuid_for('User',id),id FROM public."User" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.teacher_refs SELECT rehearsal_target.uuid_for('Teacher',id),id FROM public."Teacher" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.dormitory_refs SELECT rehearsal_target.uuid_for('Dormitory',id),id FROM public."Dormitory" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.class_refs SELECT rehearsal_target.uuid_for('Class',id),id FROM public."Class" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.slot_refs SELECT rehearsal_target.uuid_for('ScheduleSlot',id),id FROM public."ScheduleSlot" ON CONFLICT (legacy_id) DO NOTHING;

INSERT INTO rehearsal_target.schedules
SELECT rehearsal_target.uuid_for('Schedule',id),id,rehearsal_target.uuid_for('Class',"classId"),
 rehearsal_target.uuid_for('Subject',"subjectId"),rehearsal_target.uuid_for('Teacher',"teacherId"),
 rehearsal_target.uuid_for('ScheduleSlot',"scheduleSlotId"),"dayOfWeek",active,"validFrom","validTo","createdAt","updatedAt"
FROM public."Schedule" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.student_enrollments
SELECT rehearsal_target.uuid_for('History',id),id,rehearsal_target.uuid_for('Student',"studentId"),
 rehearsal_target.uuid_for('Class',"classId"),"startDate","endDate",status::text,score,
 "classNameAtThatTime","classTeacherAtThatTime","dormNameAtThatTime","trackNameAtThatTime","createdAt","updatedAt"
FROM public."History" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.dormitory_assignments
SELECT rehearsal_target.uuid_for('DormitoryHistory',id),id,rehearsal_target.uuid_for('Student',"studentId"),
 rehearsal_target.uuid_for('Dormitory',"dormitoryId"),"startDate","endDate",status::text,"dormNameAtThatTime","createdAt","updatedAt"
FROM public."DormitoryHistory" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.absence_history
SELECT rehearsal_target.uuid_for('Absence',id),id,rehearsal_target.uuid_for('Student',"studentId"),
 rehearsal_target.uuid_for('Schedule',"scheduleId"),rehearsal_target.uuid_for('Teacher',"filledByTeacherId"),
 date,"absentDate",status::text,"autoFromPermit",note,"createdAt","updatedAt"
FROM public."Absence" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.teacher_attendance_history
SELECT rehearsal_target.uuid_for('TeacherAbsence',id),id,rehearsal_target.uuid_for('Teacher',"teacherId"),
 rehearsal_target.uuid_for('Schedule',"scheduleId"),date,"dateKey",status::text,note,"createdAt","updatedAt"
FROM public."TeacherAbsence" ON CONFLICT (legacy_id) DO NOTHING;
INSERT INTO rehearsal_target.permit_history
SELECT rehearsal_target.uuid_for('Permit',id),id,rehearsal_target.uuid_for('Student',"studentId"),
 rehearsal_target.uuid_for('User',"createdByUserId"),"startDate","endDate","allowedSlots",reason,"permitSTatus"::text,"createdAt","updatedAt"
FROM public."Permit" ON CONFLICT (legacy_id) DO NOTHING;

CREATE TEMP TABLE history_checks (domain text NOT NULL, mismatches bigint NOT NULL) ON COMMIT DROP;
INSERT INTO history_checks
SELECT 'user_refs',count(*) FROM public."User" s FULL JOIN rehearsal_target.user_refs t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR t.id IS DISTINCT FROM rehearsal_target.uuid_for('User',s.id)
UNION ALL
SELECT 'teacher_refs',count(*) FROM public."Teacher" s FULL JOIN rehearsal_target.teacher_refs t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR t.id IS DISTINCT FROM rehearsal_target.uuid_for('Teacher',s.id)
UNION ALL
SELECT 'dormitory_refs',count(*) FROM public."Dormitory" s FULL JOIN rehearsal_target.dormitory_refs t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR t.id IS DISTINCT FROM rehearsal_target.uuid_for('Dormitory',s.id)
UNION ALL
SELECT 'class_refs',count(*) FROM public."Class" s FULL JOIN rehearsal_target.class_refs t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR t.id IS DISTINCT FROM rehearsal_target.uuid_for('Class',s.id)
UNION ALL
SELECT 'slot_refs',count(*) FROM public."ScheduleSlot" s FULL JOIN rehearsal_target.slot_refs t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR t.id IS DISTINCT FROM rehearsal_target.uuid_for('ScheduleSlot',s.id)
UNION ALL
SELECT 'schedules',count(*) FROM public."Schedule" s FULL JOIN rehearsal_target.schedules t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.class_id,t.subject_id,t.teacher_id,t.slot_id,t.day_of_week,t.active,t.valid_from,t.valid_to,t.created_at,t.updated_at)
 IS DISTINCT FROM ROW(rehearsal_target.uuid_for('Schedule',s.id),rehearsal_target.uuid_for('Class',s."classId"),rehearsal_target.uuid_for('Subject',s."subjectId"),rehearsal_target.uuid_for('Teacher',s."teacherId"),rehearsal_target.uuid_for('ScheduleSlot',s."scheduleSlotId"),s."dayOfWeek",s.active,s."validFrom",s."validTo",s."createdAt",s."updatedAt")
UNION ALL
SELECT 'student_enrollments',count(*) FROM public."History" s FULL JOIN rehearsal_target.student_enrollments t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.student_id,t.class_id,t.start_date,t.end_date,t.status,t.score,t.class_snapshot,t.teacher_snapshot,t.dorm_snapshot,t.track_snapshot,t.created_at,t.updated_at)
 IS DISTINCT FROM ROW(rehearsal_target.uuid_for('History',s.id),rehearsal_target.uuid_for('Student',s."studentId"),rehearsal_target.uuid_for('Class',s."classId"),s."startDate",s."endDate",s.status::text,s.score,s."classNameAtThatTime",s."classTeacherAtThatTime",s."dormNameAtThatTime",s."trackNameAtThatTime",s."createdAt",s."updatedAt")
UNION ALL
SELECT 'dormitory_assignments',count(*) FROM public."DormitoryHistory" s FULL JOIN rehearsal_target.dormitory_assignments t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.student_id,t.dormitory_id,t.start_date,t.end_date,t.status,t.dorm_snapshot,t.created_at,t.updated_at)
 IS DISTINCT FROM ROW(rehearsal_target.uuid_for('DormitoryHistory',s.id),rehearsal_target.uuid_for('Student',s."studentId"),rehearsal_target.uuid_for('Dormitory',s."dormitoryId"),s."startDate",s."endDate",s.status::text,s."dormNameAtThatTime",s."createdAt",s."updatedAt")
UNION ALL
SELECT 'absence_history',count(*) FROM public."Absence" s FULL JOIN rehearsal_target.absence_history t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.student_id,t.schedule_id,t.filled_by_teacher_id,t.recorded_date,t.absent_date,t.status,t.auto_from_permit,t.note,t.created_at,t.updated_at)
 IS DISTINCT FROM ROW(rehearsal_target.uuid_for('Absence',s.id),rehearsal_target.uuid_for('Student',s."studentId"),rehearsal_target.uuid_for('Schedule',s."scheduleId"),rehearsal_target.uuid_for('Teacher',s."filledByTeacherId"),s.date,s."absentDate",s.status::text,s."autoFromPermit",s.note,s."createdAt",s."updatedAt")
UNION ALL
SELECT 'teacher_attendance_history',count(*) FROM public."TeacherAbsence" s FULL JOIN rehearsal_target.teacher_attendance_history t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.teacher_id,t.schedule_id,t.recorded_date,t.date_key,t.status,t.note,t.created_at,t.updated_at)
 IS DISTINCT FROM ROW(rehearsal_target.uuid_for('TeacherAbsence',s.id),rehearsal_target.uuid_for('Teacher',s."teacherId"),rehearsal_target.uuid_for('Schedule',s."scheduleId"),s.date,s."dateKey",s.status::text,s.note,s."createdAt",s."updatedAt")
UNION ALL
SELECT 'permit_history',count(*) FROM public."Permit" s FULL JOIN rehearsal_target.permit_history t ON t.legacy_id=s.id
WHERE s.id IS NULL OR t.id IS NULL OR ROW(t.id,t.student_id,t.created_by_user_id,t.start_date,t.end_date,t.allowed_slots,t.reason,t.status,t.created_at,t.updated_at)
 IS DISTINCT FROM ROW(rehearsal_target.uuid_for('Permit',s.id),rehearsal_target.uuid_for('Student',s."studentId"),rehearsal_target.uuid_for('User',s."createdByUserId"),s."startDate",s."endDate",s."allowedSlots",s.reason,s."permitSTatus"::text,s."createdAt",s."updatedAt");

DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM history_checks WHERE mismatches <> 0) THEN RAISE EXCEPTION 'history reconciliation failed'; END IF;
END $$;
SELECT 'history_'||domain||'_mismatches',mismatches FROM history_checks ORDER BY domain;
SELECT 'history_schedules',count(*) FROM rehearsal_target.schedules
UNION ALL SELECT 'history_student_enrollments',count(*) FROM rehearsal_target.student_enrollments
UNION ALL SELECT 'history_dormitory_assignments',count(*) FROM rehearsal_target.dormitory_assignments
UNION ALL SELECT 'history_absences',count(*) FROM rehearsal_target.absence_history
UNION ALL SELECT 'history_teacher_absences',count(*) FROM rehearsal_target.teacher_attendance_history
UNION ALL SELECT 'history_permits',count(*) FROM rehearsal_target.permit_history
UNION ALL SELECT 'history_open_permits',count(*) FROM rehearsal_target.permit_history WHERE end_date IS NULL
UNION ALL SELECT 'history_duplicate_student_class_slot_day_groups',count(*) FROM (
 SELECT a.student_id,s.class_id,s.slot_id,a.absent_date
 FROM rehearsal_target.absence_history a JOIN rehearsal_target.schedules s ON s.id=a.schedule_id
 GROUP BY 1,2,3,4 HAVING count(*)>1
) duplicates;
COMMIT;

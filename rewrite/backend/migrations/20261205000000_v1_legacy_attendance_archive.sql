-- Historical source rows are stored one-to-one before any session grouping.
-- Dates remain source values; the UTC decision for schedules does not extend here.
CREATE TABLE academic_legacy_attendance_records (
    id uuid PRIMARY KEY,
    legacy_id text NOT NULL UNIQUE,
    student_id uuid NOT NULL REFERENCES academic_students(id) ON DELETE RESTRICT,
    schedule_id uuid NOT NULL REFERENCES academic_schedule_versions(id) ON DELETE RESTRICT,
    filled_by_teacher_id uuid REFERENCES academic_teachers(id) ON DELETE RESTRICT,
    source_date timestamp without time zone NOT NULL,
    source_date_key text NOT NULL,
    status text NOT NULL CHECK (status IN ('PRESENT','SICK','PERMIT','ABSENT')),
    auto_from_permit boolean NOT NULL,
    note text,
    source_created_at timestamp without time zone NOT NULL,
    source_updated_at timestamp without time zone NOT NULL
);
CREATE INDEX academic_legacy_attendance_student_idx ON academic_legacy_attendance_records(student_id, source_date_key, id);
CREATE INDEX academic_legacy_attendance_schedule_idx ON academic_legacy_attendance_records(schedule_id, source_date_key, id);
CREATE TABLE academic_legacy_teacher_attendance_records (
    id uuid PRIMARY KEY,
    legacy_id text NOT NULL UNIQUE,
    teacher_id uuid NOT NULL REFERENCES academic_teachers(id) ON DELETE RESTRICT,
    schedule_id uuid NOT NULL REFERENCES academic_schedule_versions(id) ON DELETE RESTRICT,
    source_date timestamp without time zone NOT NULL,
    source_date_key text NOT NULL,
    status text NOT NULL CHECK (status IN ('PRESENT','SICK','PERMIT','ABSENT')),
    note text,
    source_created_at timestamp without time zone NOT NULL,
    source_updated_at timestamp without time zone NOT NULL
);
CREATE INDEX academic_legacy_teacher_attendance_idx ON academic_legacy_teacher_attendance_records(teacher_id, source_date_key, id);
-- Each original source row is compared at replay; it must not be interpreted as
-- a UKS visit, a return from outside, or an actual attendance session.
CREATE TABLE academic_legacy_attendance_import_snapshots (
    source_type text NOT NULL CHECK(source_type IN ('student_attendance','teacher_attendance')),
    legacy_id text NOT NULL,
    source_values jsonb NOT NULL,
    PRIMARY KEY(source_type, legacy_id)
);

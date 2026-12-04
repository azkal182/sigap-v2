-- V0d teacher identity and legacy teaching assignments. Teacher dormitories
-- describe teaching assignments, never account authorization grants.
CREATE TABLE academic_teachers (
    id uuid PRIMARY KEY,
    legacy_id text UNIQUE,
    user_id uuid NOT NULL UNIQUE REFERENCES identity_users(id) ON DELETE RESTRICT,
    name text NOT NULL CHECK (length(btrim(name)) > 0),
    active boolean NOT NULL DEFAULT true,
    legacy_deleted_at timestamp without time zone,
    legacy_salary_grade text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX academic_teachers_name_idx ON academic_teachers(name, id);

CREATE TABLE academic_teacher_dormitories (
    teacher_id uuid NOT NULL REFERENCES academic_teachers(id) ON DELETE RESTRICT,
    dormitory_id uuid NOT NULL REFERENCES academic_dormitories(id) ON DELETE RESTRICT,
    PRIMARY KEY (teacher_id, dormitory_id)
);

CREATE INDEX academic_teacher_dormitories_dormitory_idx
    ON academic_teacher_dormitories(dormitory_id, teacher_id);

-- Retain the source values used by the importer, not mutable target values.
-- This detects source drift while allowing subsequent edits in the preview.
CREATE TABLE academic_teacher_legacy_snapshots (
    entity_type text NOT NULL CHECK (entity_type IN ('teacher', 'teacher_dormitory')),
    legacy_key text NOT NULL,
    source_values jsonb NOT NULL,
    PRIMARY KEY (entity_type, legacy_key)
);
CREATE TABLE academic_teacher_audit_events (
    id uuid PRIMARY KEY,
    occurred_at timestamptz NOT NULL DEFAULT now(),
    actor_id uuid REFERENCES identity_users(id) ON DELETE RESTRICT,
    request_id uuid NOT NULL,
    action text NOT NULL CHECK(action IN ('teacher.list','schedule.list','schedule.conflicts','schedule.create','schedule.close')),
    outcome text NOT NULL CHECK(outcome IN ('success','denied')),
    target_id uuid
);
CREATE INDEX academic_teacher_audit_actor_time_idx ON academic_teacher_audit_events(actor_id,occurred_at DESC);

-- Assignment history is separate from account access and from historic
-- per-occurrence substitutions. Application transactions enforce nonoverlap.
CREATE TABLE academic_teacher_substitute_pairs (
    id uuid PRIMARY KEY,
    primary_teacher_id uuid NOT NULL REFERENCES academic_teachers(id) ON DELETE RESTRICT,
    substitute_teacher_id uuid NOT NULL REFERENCES academic_teachers(id) ON DELETE RESTRICT,
    valid_from timestamptz NOT NULL,
    valid_to timestamptz,
    CHECK(primary_teacher_id <> substitute_teacher_id),
    CHECK(valid_to IS NULL OR valid_to > valid_from)
);
CREATE INDEX academic_teacher_substitute_primary_idx ON academic_teacher_substitute_pairs(primary_teacher_id,valid_from);
CREATE INDEX academic_teacher_substitute_substitute_idx ON academic_teacher_substitute_pairs(substitute_teacher_id,valid_from);

-- Legacy time values are retained separately from validated operational slots.
CREATE TABLE academic_schedule_slots (
    id uuid PRIMARY KEY,
    legacy_id text UNIQUE,
    dormitory_id uuid NOT NULL REFERENCES academic_dormitories(id) ON DELETE RESTRICT,
    slot_number integer NOT NULL,
    start_time time NOT NULL,
    end_time time NOT NULL,
    CHECK (start_time < end_time)
);
CREATE INDEX academic_schedule_slots_dormitory_idx ON academic_schedule_slots(dormitory_id,slot_number,id);

CREATE TABLE academic_schedule_versions (
    id uuid PRIMARY KEY,
    legacy_id text UNIQUE,
    class_id uuid NOT NULL REFERENCES academic_classes(id) ON DELETE RESTRICT,
    subject_id uuid NOT NULL REFERENCES academic_subjects(id) ON DELETE RESTRICT,
    teacher_id uuid NOT NULL REFERENCES academic_teachers(id) ON DELETE RESTRICT,
    slot_id uuid NOT NULL REFERENCES academic_schedule_slots(id) ON DELETE RESTRICT,
    -- FullCalendar convention used by the legacy scheduling form: 0 = Sunday.
    day_of_week smallint NOT NULL CHECK(day_of_week BETWEEN 0 AND 6),
    active boolean NOT NULL,
    ended_at timestamptz,
    valid_from timestamp without time zone NOT NULL,
    valid_to timestamp without time zone,
    time_basis text NOT NULL CHECK(time_basis IN ('LEGACY_UNKNOWN','ASIA_JAKARTA')),
    CHECK(time_basis = 'LEGACY_UNKNOWN' OR valid_to IS NULL OR valid_to > valid_from)
);
CREATE INDEX academic_schedule_versions_class_idx ON academic_schedule_versions(class_id,day_of_week,slot_id);
CREATE INDEX academic_schedule_versions_teacher_idx ON academic_schedule_versions(teacher_id,day_of_week,slot_id);

CREATE TABLE academic_schedule_legacy_snapshots (
    entity_type text NOT NULL CHECK (entity_type IN ('slot', 'schedule')),
    legacy_key text NOT NULL,
    source_values jsonb NOT NULL,
    PRIMARY KEY (entity_type,legacy_key)
);

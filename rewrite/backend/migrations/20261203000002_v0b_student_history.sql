-- Preserve legacy history separately from current placement and never infer timezone.
CREATE TABLE academic_student_class_history (
 id uuid PRIMARY KEY,
 legacy_id text UNIQUE,
 student_id uuid NOT NULL REFERENCES academic_students(id) ON DELETE RESTRICT,
 class_id uuid NOT NULL REFERENCES academic_classes(id) ON DELETE RESTRICT,
 start_at timestamp without time zone NOT NULL,
 end_at timestamp without time zone,
 end_time_basis text CHECK(end_time_basis IN ('LEGACY_UNKNOWN','ASIA_JAKARTA')),
 source_end_at timestamp without time zone,
 source_status text,
 status text NOT NULL,
 score integer,
 class_name_snapshot text,
 teacher_name_snapshot text,
 dormitory_name_snapshot text,
 track_name_snapshot text,
 source_created_at timestamp without time zone,
 source_updated_at timestamp without time zone,
 time_basis text NOT NULL CHECK(time_basis IN ('LEGACY_UNKNOWN','ASIA_JAKARTA'))
);
CREATE INDEX academic_student_class_history_student_time_idx ON academic_student_class_history(student_id,start_at DESC,id DESC);
CREATE TABLE academic_student_dormitory_history (
 id uuid PRIMARY KEY,
 legacy_id text UNIQUE,
 student_id uuid NOT NULL REFERENCES academic_students(id) ON DELETE RESTRICT,
 dormitory_id uuid NOT NULL REFERENCES academic_dormitories(id) ON DELETE RESTRICT,
 start_at timestamp without time zone NOT NULL,
 end_at timestamp without time zone,
 end_time_basis text CHECK(end_time_basis IN ('LEGACY_UNKNOWN','ASIA_JAKARTA')),
 source_end_at timestamp without time zone,
 source_status text,
 status text NOT NULL,
 dormitory_name_snapshot text NOT NULL,
 source_created_at timestamp without time zone,
 source_updated_at timestamp without time zone,
 time_basis text NOT NULL CHECK(time_basis IN ('LEGACY_UNKNOWN','ASIA_JAKARTA'))
);
CREATE INDEX academic_student_dormitory_history_student_time_idx ON academic_student_dormitory_history(student_id,start_at DESC,id DESC);
ALTER TABLE access_audit_events DROP CONSTRAINT access_audit_events_action_check;
ALTER TABLE access_audit_events ADD CONSTRAINT access_audit_events_action_check CHECK(action IN ('student.list','student.detail','student.history','student.member_search','student.create'));
CREATE TABLE academic_history_import_runs (
 source_sha256 text PRIMARY KEY CHECK(length(source_sha256)=64),
 class_count bigint NOT NULL,
 dormitory_count bigint NOT NULL,
 imported_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE student_mutation_audit_events (
 id uuid PRIMARY KEY,
 occurred_at timestamptz NOT NULL DEFAULT now(),
 actor_id uuid NOT NULL REFERENCES identity_users(id) ON DELETE RESTRICT,
 request_id uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('student.create')),
 outcome text NOT NULL CHECK(outcome IN ('success')),
 target_id uuid NOT NULL REFERENCES academic_students(id) ON DELETE RESTRICT
);
CREATE INDEX student_mutation_audit_events_actor_time_idx ON student_mutation_audit_events(actor_id,occurred_at DESC);
ALTER TABLE academic_students ADD COLUMN last_dormitory_id uuid;
ALTER TABLE academic_students ADD CONSTRAINT academic_students_last_dormitory_group_fk FOREIGN KEY(last_dormitory_id,group_scope) REFERENCES academic_dormitories(id,group_scope) ON DELETE RESTRICT;
CREATE TABLE academic_student_lifecycle_events (
 id uuid PRIMARY KEY,
 student_id uuid NOT NULL REFERENCES academic_students(id) ON DELETE RESTRICT,
 actor_id uuid NOT NULL REFERENCES identity_users(id) ON DELETE RESTRICT,
 event_type text NOT NULL CHECK(event_type IN ('GRADUATED','RESIGNED','EXPELLED','TRANSFERRED','REACTIVATED','PLACED')),
 event_date date NOT NULL,
 previous_status text NOT NULL,
 new_status text NOT NULL,
 dormitory_id uuid REFERENCES academic_dormitories(id) ON DELETE RESTRICT,
 reason text,
 notes text,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX academic_student_lifecycle_student_date_idx ON academic_student_lifecycle_events(student_id,event_date DESC,id DESC);
ALTER TABLE student_mutation_audit_events DROP CONSTRAINT student_mutation_audit_events_action_check;
ALTER TABLE student_mutation_audit_events ADD CONSTRAINT student_mutation_audit_events_action_check CHECK(action IN ('student.create','student.exit','student.reactivate','student.assign','student.options','student.refresh_identity'));
ALTER TABLE access_audit_events DROP CONSTRAINT access_audit_events_action_check;
ALTER TABLE access_audit_events ADD CONSTRAINT access_audit_events_action_check CHECK(action IN ('student.list','student.detail','student.history','student.member_search','student.create','student.exit','student.reactivate','student.assign','student.options','student.refresh_identity'));

-- Retain original legacy exit information without inferring timezone or a new actor.
CREATE TABLE academic_legacy_student_exit (
 student_id uuid PRIMARY KEY REFERENCES academic_students(id) ON DELETE RESTRICT,
 legacy_student_id text NOT NULL UNIQUE,
 exit_at timestamp without time zone,
 exit_reason text,
 exit_notes text
);

-- Hide already-imported preview rows excluded by the current migration policy; preserve their IDs and data.
CREATE TABLE academic_migration_excluded_students (
 student_id uuid PRIMARY KEY REFERENCES academic_students(id) ON DELETE RESTRICT,
 reason text NOT NULL CHECK(reason='NO_DORMITORY_OR_HISTORY')
);

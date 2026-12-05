-- Legacy permit timestamps are UTC by explicit owner decision; wall-clock
-- source values and original IDs remain unchanged. They are not UKS visits or
-- evidence of a physical return to the dormitory.
CREATE TABLE academic_legacy_permits (
 id uuid PRIMARY KEY,
 legacy_id text NOT NULL UNIQUE,
 student_id uuid NOT NULL REFERENCES academic_students(id) ON DELETE RESTRICT,
 created_by_user_id uuid NOT NULL REFERENCES identity_users(id) ON DELETE RESTRICT,
 start_at timestamp without time zone NOT NULL,
 end_at timestamp without time zone,
 allowed_slots integer[] NOT NULL,
 status text NOT NULL CHECK(status IN ('SICK','PERMIT')),
 reason text NOT NULL,
 source_created_at timestamp without time zone NOT NULL,
 source_updated_at timestamp without time zone NOT NULL,
 time_basis text NOT NULL CHECK(time_basis='LEGACY_UTC')
);
CREATE INDEX academic_legacy_permits_student_time_idx ON academic_legacy_permits(student_id,start_at,end_at);
CREATE TABLE academic_legacy_permit_snapshots (
 legacy_id text PRIMARY KEY,
 source_values jsonb NOT NULL
);

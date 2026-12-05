-- One first writer per class, slot number and Jakarta calendar date. The slot
-- number survives slot-version changes. Historical source rows stay separate.
CREATE TABLE academic_attendance_sessions (
 id uuid PRIMARY KEY,
 class_id uuid NOT NULL REFERENCES academic_classes(id),
 schedule_id uuid NOT NULL REFERENCES academic_schedule_versions(id),
 root_schedule_id uuid NOT NULL REFERENCES academic_schedule_versions(id),
 slot_number integer NOT NULL,
 attendance_date date NOT NULL,
 primary_teacher_id uuid NOT NULL REFERENCES academic_teachers(id),
 actual_teacher_id uuid NOT NULL REFERENCES academic_teachers(id),
 submitted_by_user_id uuid NOT NULL REFERENCES identity_users(id),
 submitted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(class_id,slot_number,attendance_date),
 UNIQUE(root_schedule_id,attendance_date)
);
CREATE TABLE academic_attendance_records (
 id uuid PRIMARY KEY,
 session_id uuid NOT NULL REFERENCES academic_attendance_sessions(id),
 student_id uuid NOT NULL REFERENCES academic_students(id),
 status text NOT NULL CHECK(status IN ('PRESENT','SICK','PERMIT','ABSENT')),
 note text,
 revision integer NOT NULL DEFAULT 0 CHECK(revision>=0),
 UNIQUE(session_id,student_id)
);
CREATE TABLE academic_attendance_teacher_statuses (
 session_id uuid NOT NULL REFERENCES academic_attendance_sessions(id),
 teacher_id uuid NOT NULL REFERENCES academic_teachers(id),
 status text NOT NULL CHECK(status IN ('PRESENT','ABSENT')),
 PRIMARY KEY(session_id,teacher_id)
);
CREATE TABLE academic_attendance_corrections (
 id uuid PRIMARY KEY,
 record_id uuid NOT NULL REFERENCES academic_attendance_records(id),
 actor_id uuid NOT NULL REFERENCES identity_users(id),
 old_status text NOT NULL CHECK(old_status IN ('PRESENT','SICK','PERMIT','ABSENT')),
 new_status text NOT NULL CHECK(new_status IN ('PRESENT','SICK','PERMIT','ABSENT')),
 old_note text,
 new_note text,
 reason text NOT NULL CHECK(length(btrim(reason))>0),
 corrected_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE academic_attendance_idempotency (
 actor_id uuid NOT NULL REFERENCES identity_users(id),
 idempotency_key uuid NOT NULL,
 request_hash bytea NOT NULL CHECK(octet_length(request_hash)=32),
 session_id uuid NOT NULL REFERENCES academic_attendance_sessions(id),
 PRIMARY KEY(actor_id,idempotency_key)
);
CREATE TABLE academic_attendance_audit_events (
 id uuid PRIMARY KEY,
 actor_id uuid REFERENCES identity_users(id),
 request_id uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('attendance.preview','attendance.submit','attendance.correct','attendance.monitor')),
 outcome text NOT NULL CHECK(outcome IN ('success','denied')),
 target_id uuid,
 occurred_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX academic_attendance_audit_time_idx ON academic_attendance_audit_events(occurred_at DESC,id);
INSERT INTO access_permissions(id,resource,action) VALUES
 ('feafdd6c-8915-4f54-9e7a-699284f4d101','attendance','view'),
 ('feafdd6c-8915-4f54-9e7a-699284f4d102','attendance','create'),
 ('feafdd6c-8915-4f54-9e7a-699284f4d103','attendance','correct'),
 ('feafdd6c-8915-4f54-9e7a-699284f4d104','attendance','monitor')
ON CONFLICT(resource,action) DO NOTHING;

CREATE TABLE academic_teacher_dormitory_changes (
 id uuid PRIMARY KEY,
 teacher_id uuid NOT NULL REFERENCES academic_teachers(id) ON DELETE RESTRICT,
 dormitory_id uuid NOT NULL REFERENCES academic_dormitories(id) ON DELETE RESTRICT,
 action text NOT NULL CHECK(action IN ('added','removed')),
 actor_id uuid NOT NULL REFERENCES identity_users(id) ON DELETE RESTRICT,
 occurred_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE academic_teacher_audit_events DROP CONSTRAINT academic_teacher_audit_events_action_check;
ALTER TABLE academic_teacher_audit_events ADD CONSTRAINT academic_teacher_audit_events_action_check
 CHECK(action IN ('teacher.list','teacher.create','teacher.update','teacher.activate','teacher.deactivate','teacher.dormitories','teacher.substitute','teacher.substitute.read','schedule.list','schedule.conflicts','schedule.create','schedule.close','schedule.reslot','slot.list','slot.create','slot.update','homeroom.read','homeroom.assign'));

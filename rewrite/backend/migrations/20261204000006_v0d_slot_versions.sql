ALTER TABLE academic_schedule_slots ADD COLUMN retired_at timestamptz;
DROP INDEX academic_schedule_slots_number_unique;
CREATE UNIQUE INDEX academic_schedule_slots_number_unique
    ON academic_schedule_slots(dormitory_id,slot_number) WHERE retired_at IS NULL;

-- Legacy dates retain their original time basis. The time at which a rewritten
-- version started is separate, so copying a schedule never reinterprets them.
ALTER TABLE academic_schedule_versions ADD COLUMN effective_from timestamptz;
ALTER TABLE academic_schedule_versions ADD COLUMN source_schedule_id uuid REFERENCES academic_schedule_versions(id) ON DELETE RESTRICT;

ALTER TABLE academic_teacher_audit_events DROP CONSTRAINT academic_teacher_audit_events_action_check;
ALTER TABLE academic_teacher_audit_events ADD CONSTRAINT academic_teacher_audit_events_action_check
 CHECK(action IN ('teacher.list','teacher.create','teacher.substitute','teacher.substitute.read','schedule.list','schedule.conflicts','schedule.create','schedule.close','schedule.reslot','slot.list','slot.create','slot.update','homeroom.read','homeroom.assign'));

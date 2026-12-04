-- The V0d snapshot contains no duplicate dormitory/slot number combinations.
-- Fail instead of silently merging if the target has changed in the meantime.
CREATE UNIQUE INDEX academic_schedule_slots_number_unique
    ON academic_schedule_slots(dormitory_id,slot_number);

ALTER TABLE academic_teacher_audit_events
    DROP CONSTRAINT academic_teacher_audit_events_action_check;
ALTER TABLE academic_teacher_audit_events
    ADD CONSTRAINT academic_teacher_audit_events_action_check
    CHECK(action IN ('teacher.list','schedule.list','schedule.conflicts','schedule.create','schedule.close','slot.list','slot.create'));

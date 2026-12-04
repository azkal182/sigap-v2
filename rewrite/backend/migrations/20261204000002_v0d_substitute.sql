-- Each active relationship has exactly one primary and one substitute.
-- Historical relationships remain closed and are never overwritten.
CREATE UNIQUE INDEX academic_teacher_substitute_primary_open
    ON academic_teacher_substitute_pairs(primary_teacher_id) WHERE valid_to IS NULL;
CREATE UNIQUE INDEX academic_teacher_substitute_substitute_open
    ON academic_teacher_substitute_pairs(substitute_teacher_id) WHERE valid_to IS NULL;
ALTER TABLE academic_teacher_audit_events
    DROP CONSTRAINT academic_teacher_audit_events_action_check;
ALTER TABLE academic_teacher_audit_events
    ADD CONSTRAINT academic_teacher_audit_events_action_check
    CHECK(action IN ('teacher.list','teacher.substitute','schedule.list','schedule.conflicts','schedule.create','schedule.close','slot.list','slot.create'));

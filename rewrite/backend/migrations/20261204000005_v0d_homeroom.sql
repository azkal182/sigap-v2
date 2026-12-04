CREATE TABLE academic_class_homeroom_assignments (
    id uuid PRIMARY KEY,
    class_id uuid NOT NULL REFERENCES academic_classes(id) ON DELETE RESTRICT,
    teacher_id uuid NOT NULL REFERENCES academic_teachers(id) ON DELETE RESTRICT,
    valid_from timestamptz NOT NULL,
    valid_to timestamptz,
    CHECK(valid_to IS NULL OR valid_to > valid_from)
);
CREATE UNIQUE INDEX academic_homeroom_class_open ON academic_class_homeroom_assignments(class_id) WHERE valid_to IS NULL;
CREATE UNIQUE INDEX academic_homeroom_teacher_open ON academic_class_homeroom_assignments(teacher_id) WHERE valid_to IS NULL;
ALTER TABLE academic_teacher_audit_events DROP CONSTRAINT academic_teacher_audit_events_action_check;
ALTER TABLE academic_teacher_audit_events ADD CONSTRAINT academic_teacher_audit_events_action_check
 CHECK(action IN ('teacher.list','teacher.create','teacher.substitute','teacher.substitute.read','schedule.list','schedule.conflicts','schedule.create','schedule.close','slot.list','slot.create','homeroom.read','homeroom.assign'));

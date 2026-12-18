-- Allow auditing manual edits to student external_member_id.
ALTER TABLE student_mutation_audit_events DROP CONSTRAINT IF EXISTS student_mutation_audit_events_action_check;
ALTER TABLE student_mutation_audit_events ADD CONSTRAINT student_mutation_audit_events_action_check
    CHECK (action = ANY (ARRAY[
        'student.create'::text,
        'student.exit'::text,
        'student.reactivate'::text,
        'student.assign'::text,
        'student.options'::text,
        'student.refresh_identity'::text,
        'student.update_external_member'::text
    ]));

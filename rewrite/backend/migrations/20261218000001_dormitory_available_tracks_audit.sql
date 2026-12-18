-- Allow auditing available-tracks lookup per dormitory.
ALTER TABLE academic_structure_audit_events DROP CONSTRAINT IF EXISTS academic_structure_audit_events_action_check;
ALTER TABLE academic_structure_audit_events ADD CONSTRAINT academic_structure_audit_events_action_check
    CHECK (action = ANY (ARRAY[
        'dormitory.list'::text,
        'dormitory.detail'::text,
        'dormitory.create'::text,
        'dormitory.update'::text,
        'structure.detail'::text,
        'track.available_list'::text,
        'track.update'::text,
        'subject.update'::text,
        'track.create'::text,
        'class.create'::text,
        'subject.create'::text,
        'class.update'::text,
        'sks.create'::text,
        'sks.archive'::text,
        'sks.version'::text,
        'sks.reconciliation'::text,
        'track.attach'::text,
        'track.detach'::text,
        'track.reorder'::text,
        'enrollment.move_dormitory'::text,
        'enrollment.transfer'::text,
        'enrollment.promote'::text
    ]));

-- Allow student and SKS version lookup audit actions for exam registration pickers.

ALTER TABLE academic_exam_audit_events
  DROP CONSTRAINT IF EXISTS academic_exam_audit_events_action_check;

ALTER TABLE academic_exam_audit_events
  ADD CONSTRAINT academic_exam_audit_events_action_check
  CHECK (action IN (
    'exam.registration_list',
    'exam.registration_create',
    'exam.registration_cancel',
    'exam.result_record',
    'exam.result_correct',
    'exam.progress_view',
    'exam.student_lookup',
    'exam.sks_lookup'
  ));

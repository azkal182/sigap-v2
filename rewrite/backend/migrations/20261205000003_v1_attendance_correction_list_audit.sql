ALTER TABLE academic_attendance_audit_events DROP CONSTRAINT academic_attendance_audit_events_action_check;
ALTER TABLE academic_attendance_audit_events ADD CONSTRAINT academic_attendance_audit_events_action_check CHECK(action IN ('attendance.preview','attendance.submit','attendance.correct','attendance.correction_list','attendance.monitor'));

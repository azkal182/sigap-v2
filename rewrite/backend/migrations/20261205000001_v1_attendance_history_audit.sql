ALTER TABLE access_audit_events DROP CONSTRAINT access_audit_events_action_check;
ALTER TABLE access_audit_events ADD CONSTRAINT access_audit_events_action_check CHECK(action IN ('student.list','student.detail','student.history','student.attendance_history','student.member_search','student.create','student.exit','student.reactivate','student.assign','student.options','student.refresh_identity'));

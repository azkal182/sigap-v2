ALTER TABLE academic_teacher_audit_events DROP CONSTRAINT academic_teacher_audit_events_action_check;
ALTER TABLE academic_teacher_audit_events ADD CONSTRAINT academic_teacher_audit_events_action_check
 CHECK(action IN ('teacher.list','teacher.detail','teacher.create','teacher.update','teacher.activate','teacher.deactivate','teacher.dormitories','teacher.substitute','teacher.substitute.read','schedule.list','schedule.conflicts','schedule.create','schedule.close','schedule.reslot','slot.list','slot.create','slot.update','slot.close','homeroom.read','homeroom.assign','homeroom.close'));

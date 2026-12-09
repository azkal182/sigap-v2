-- Allow student lookup audit actions for security gate and UKS health visit pickers.

ALTER TABLE security_gate_audit_events
  DROP CONSTRAINT IF EXISTS security_gate_audit_events_action_check;

ALTER TABLE security_gate_audit_events
  ADD CONSTRAINT security_gate_audit_events_action_check
  CHECK (action IN (
    'security.gate_list',
    'security.gate_depart',
    'security.gate_return',
    'security.gate_correct',
    'security.student_lookup'
  ));

ALTER TABLE health_visit_audit_events
  DROP CONSTRAINT IF EXISTS health_visit_audit_events_action_check;

ALTER TABLE health_visit_audit_events
  ADD CONSTRAINT health_visit_audit_events_action_check
  CHECK (action IN (
    'health.visit_list',
    'health.visit_create',
    'health.visit_return',
    'health.visit_correct',
    'health.student_lookup'
  ));

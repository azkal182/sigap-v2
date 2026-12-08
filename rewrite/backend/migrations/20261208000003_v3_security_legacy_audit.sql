-- V3: Allow auditing read access to legacy KEAMANAN permits archive.

ALTER TABLE security_gate_audit_events
  DROP CONSTRAINT IF EXISTS security_gate_audit_events_action_check;

ALTER TABLE security_gate_audit_events
  ADD CONSTRAINT security_gate_audit_events_action_check
    CHECK (action IN (
      'security.gate_list',
      'security.gate_depart',
      'security.gate_return',
      'security.gate_correct',
      'security.legacy_list'
    ));

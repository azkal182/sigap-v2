-- The owner confirmed that all legacy schedule wall-clock values represent UTC.
-- Preserve the original timestamp values, identifiers, snapshots and invalid intervals.
ALTER TABLE academic_schedule_versions DROP CONSTRAINT academic_schedule_versions_time_basis_check;
ALTER TABLE academic_schedule_versions DROP CONSTRAINT academic_schedule_versions_check;
UPDATE academic_schedule_versions SET time_basis = 'LEGACY_UTC' WHERE time_basis = 'LEGACY_UNKNOWN';
ALTER TABLE academic_schedule_versions ADD CONSTRAINT academic_schedule_versions_time_basis_check CHECK (time_basis IN ('LEGACY_UTC', 'ASIA_JAKARTA'));
ALTER TABLE academic_schedule_versions ADD CONSTRAINT academic_schedule_versions_check CHECK (time_basis = 'LEGACY_UTC' OR valid_to IS NULL OR valid_to > valid_from);

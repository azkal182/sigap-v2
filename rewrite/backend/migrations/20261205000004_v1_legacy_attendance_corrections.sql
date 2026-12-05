-- Preserve source snapshots and every historical row while recording explicit corrections.
ALTER TABLE academic_legacy_attendance_records ADD COLUMN revision integer NOT NULL DEFAULT 0 CHECK(revision>=0);
CREATE TABLE academic_legacy_attendance_corrections (
 id uuid PRIMARY KEY,
 record_id uuid NOT NULL REFERENCES academic_legacy_attendance_records(id) ON DELETE RESTRICT,
 actor_id uuid NOT NULL REFERENCES identity_users(id) ON DELETE RESTRICT,
 old_status text NOT NULL CHECK(old_status IN ('PRESENT','SICK','PERMIT','ABSENT')),
 new_status text NOT NULL CHECK(new_status IN ('PRESENT','SICK','PERMIT','ABSENT')),
 reason text NOT NULL CHECK(length(btrim(reason))>0),
 corrected_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

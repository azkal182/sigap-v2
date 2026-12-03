-- V0c source fields are nullable to allow additive import without overwriting preview edits.
ALTER TABLE academic_dormitories ADD COLUMN level integer;
ALTER TABLE academic_tracks ADD COLUMN target_days integer;
ALTER TABLE academic_tracks ADD COLUMN level integer;
ALTER TABLE academic_classes ADD COLUMN active boolean;
ALTER TABLE academic_classes ADD COLUMN teacher_name text;

-- Shared fan assignments retain the original per-dormitory level.
CREATE TABLE academic_dormitory_tracks (
 dormitory_id uuid NOT NULL REFERENCES academic_dormitories(id) ON DELETE RESTRICT,
 track_id uuid NOT NULL REFERENCES academic_tracks(id) ON DELETE RESTRICT,
 level integer NOT NULL,
 PRIMARY KEY (dormitory_id,track_id)
);
CREATE INDEX academic_dormitory_tracks_track_idx ON academic_dormitory_tracks(track_id,dormitory_id);

CREATE TABLE academic_subjects (
 id uuid PRIMARY KEY,
 legacy_id text UNIQUE,
 track_id uuid NOT NULL REFERENCES academic_tracks(id) ON DELETE RESTRICT,
 name text NOT NULL,
 source_created_at timestamp without time zone,
 source_updated_at timestamp without time zone
);
CREATE INDEX academic_subjects_track_idx ON academic_subjects(track_id,name,id);

-- One row per legacy SKS version: do not merge ambiguous legacy keys or infer time zones.
-- Invalid historical intervals remain visible for reconciliation, while new versions
-- must have a well-ordered period.
CREATE TABLE academic_sks_versions (
 id uuid PRIMARY KEY,
 legacy_id text UNIQUE,
 track_id uuid REFERENCES academic_tracks(id) ON DELETE RESTRICT,
 name text NOT NULL,
 sks_key text,
 passing_grade integer,
 valid_from timestamp without time zone NOT NULL,
 valid_to timestamp without time zone,
 deleted_at timestamp without time zone,
 deleted_time_basis text CHECK(deleted_time_basis IN ('LEGACY_UNKNOWN','ASIA_JAKARTA')),
 time_basis text NOT NULL CHECK (time_basis IN ('LEGACY_UNKNOWN','ASIA_JAKARTA')),
 CHECK (legacy_id IS NOT NULL OR valid_to IS NULL OR valid_to >= valid_from)
);
CREATE INDEX academic_sks_versions_track_idx ON academic_sks_versions(track_id,sks_key,valid_from,id);

CREATE TABLE academic_structure_import_runs (
 source_sha256 text PRIMARY KEY CHECK(length(source_sha256)=64),
 imported_at timestamptz NOT NULL DEFAULT now(),
 subject_count bigint NOT NULL,
 sks_count bigint NOT NULL,
 dormitory_track_count bigint NOT NULL
);
-- Immutable provenance enables replay detection without overwriting later edits.
CREATE TABLE academic_structure_legacy_snapshots (
 entity_type text NOT NULL CHECK(entity_type IN ('dormitory','track','class','subject','sks','dormitory_track')),
 legacy_key text NOT NULL,
 source_values jsonb NOT NULL,
 PRIMARY KEY (entity_type,legacy_key)
);
CREATE TABLE academic_structure_audit_events (
 id uuid PRIMARY KEY,
 occurred_at timestamptz NOT NULL DEFAULT now(),
 actor_id uuid REFERENCES identity_users(id) ON DELETE RESTRICT,
 request_id uuid NOT NULL,
 action text NOT NULL CHECK(action IN ('dormitory.list','dormitory.detail','dormitory.create','dormitory.update','structure.detail','track.update','subject.update','track.create','class.create','subject.create','class.update','sks.create','sks.archive','sks.version','sks.reconciliation','track.attach','track.detach','track.reorder','enrollment.move_dormitory','enrollment.transfer','enrollment.promote')),
 outcome text NOT NULL CHECK(outcome IN ('success','denied')),
 target_id uuid
);
CREATE INDEX academic_structure_audit_actor_time_idx ON academic_structure_audit_events(actor_id,occurred_at DESC);

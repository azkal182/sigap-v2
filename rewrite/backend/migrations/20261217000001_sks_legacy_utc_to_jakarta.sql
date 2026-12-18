-- Convert legacy SKS timestamps from UTC to Asia/Jakarta (WIB) per updated decision (17 Dec 2026),
-- preserving all UUIDs, sks_key, and existing deleted_at archival markers. Idempotent via time_basis guard.

UPDATE academic_sks_versions
SET
  valid_from = (valid_from AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Jakarta',
  valid_to = CASE
    WHEN valid_to IS NULL THEN NULL
    ELSE (valid_to AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Jakarta'
  END,
  time_basis = 'ASIA_JAKARTA'
WHERE legacy_id IS NOT NULL
  AND time_basis = 'LEGACY_UNKNOWN';

UPDATE academic_sks_versions
SET
  deleted_at = CASE
    WHEN deleted_at IS NULL THEN NULL
    ELSE (deleted_at AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Jakarta'
  END,
  deleted_time_basis = CASE
    WHEN deleted_at IS NULL THEN NULL
    ELSE 'ASIA_JAKARTA'
  END
WHERE legacy_id IS NOT NULL
  AND deleted_time_basis = 'LEGACY_UNKNOWN';

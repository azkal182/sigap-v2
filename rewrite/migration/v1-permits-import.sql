\set ON_ERROR_STOP on
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('sigap-v1-permit-import',0));
DO $$ BEGIN
 IF current_database() NOT IN ('sigap_test','sigap_rewrite_dev') AND current_database() IS DISTINCT FROM NULLIF(current_setting('sigap.authorized_target_db', true), '') THEN RAISE EXCEPTION 'Unexpected target'; END IF;
 IF EXISTS(SELECT 1 FROM legacy_v1."Permit" p LEFT JOIN academic_students s ON s.legacy_id=p."studentId" LEFT JOIN identity_users u ON u.legacy_id=p."createdByUserId" WHERE s.id IS NULL OR u.id IS NULL OR EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id=s.id)) THEN RAISE EXCEPTION 'Unresolved permit references'; END IF;
 IF EXISTS(SELECT 1 FROM legacy_v1."Permit" p JOIN academic_legacy_permit_snapshots x ON x.legacy_id=p.id WHERE x.source_values IS DISTINCT FROM to_jsonb(p)) OR EXISTS(SELECT 1 FROM academic_legacy_permit_snapshots x LEFT JOIN legacy_v1."Permit" p ON p.id=x.legacy_id WHERE p.id IS NULL) OR EXISTS(SELECT 1 FROM legacy_v1."Permit" p JOIN academic_legacy_permits a ON a.legacy_id=p.id LEFT JOIN academic_legacy_permit_snapshots x ON x.legacy_id=p.id WHERE x.legacy_id IS NULL) OR EXISTS(SELECT 1 FROM academic_legacy_permit_snapshots x LEFT JOIN academic_legacy_permits a ON a.legacy_id=x.legacy_id WHERE a.id IS NULL) THEN RAISE EXCEPTION 'Permit source drift or untracked target'; END IF;
END $$;
INSERT INTO academic_legacy_permits(id,legacy_id,student_id,created_by_user_id,start_at,end_at,allowed_slots,status,reason,source_created_at,source_updated_at,time_basis)
SELECT gen_random_uuid(),p.id,s.id,u.id,p."startDate",p."endDate",p."allowedSlots",p."permitSTatus",p.reason,p."createdAt",p."updatedAt",'LEGACY_UTC'
FROM legacy_v1."Permit" p JOIN academic_students s ON s.legacy_id=p."studentId" JOIN identity_users u ON u.legacy_id=p."createdByUserId"
WHERE NOT EXISTS(SELECT 1 FROM academic_legacy_permit_snapshots x WHERE x.legacy_id=p.id);
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM legacy_v1."Permit" p JOIN academic_students s ON s.legacy_id=p."studentId" JOIN identity_users u ON u.legacy_id=p."createdByUserId" LEFT JOIN academic_legacy_permits a ON a.legacy_id=p.id WHERE NOT EXISTS(SELECT 1 FROM academic_legacy_permit_snapshots x WHERE x.legacy_id=p.id) AND (a.id IS NULL OR ROW(a.student_id,a.created_by_user_id,a.start_at,a.end_at,a.allowed_slots,a.status,a.reason,a.source_created_at,a.source_updated_at,a.time_basis) IS DISTINCT FROM ROW(s.id,u.id,p."startDate",p."endDate",p."allowedSlots",p."permitSTatus",p.reason,p."createdAt",p."updatedAt",'LEGACY_UTC'::text))) THEN RAISE EXCEPTION 'Permit field reconciliation failed'; END IF;
END $$;
INSERT INTO academic_legacy_permit_snapshots SELECT id,to_jsonb(p) FROM legacy_v1."Permit" p ON CONFLICT(legacy_id) DO NOTHING;
COMMIT;

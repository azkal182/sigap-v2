\set ON_ERROR_STOP on
-- Local preview/test only. This is an initial import, never an overwrite.
BEGIN;
DO $$ BEGIN
 IF current_database() NOT IN ('sigap_test','sigap_rewrite_dev') AND current_database() IS DISTINCT FROM NULLIF(current_setting('sigap.authorized_target_db', true), '') THEN RAISE EXCEPTION 'Unexpected target'; END IF;
 IF EXISTS(SELECT 1 FROM identity_users) OR EXISTS(SELECT 1 FROM identity_roles) OR EXISTS(SELECT 1 FROM access_permissions WHERE NOT ((resource='audit' AND action='view' AND legacy_id IS NULL) OR (resource='attendance' AND action IN ('view','create','correct','monitor') AND legacy_id IS NULL) OR (resource='shadow' AND action='monitor' AND legacy_id IS NULL) OR (resource='security.gate' AND action IN ('view','record','correct') AND legacy_id IS NULL) OR (resource='health.visit' AND action IN ('view','record','correct') AND legacy_id IS NULL) OR (resource='academic.registration-test' AND action IN ('view','create','update','correct') AND legacy_id IS NULL) OR (resource='report-attend' AND action='view' AND legacy_id IS NULL) OR (resource='dormitory.report' AND action='view' AND legacy_id IS NULL) OR (resource='integration' AND action='manage' AND legacy_id IS NULL) OR (resource='leadership' AND action='view' AND legacy_id IS NULL) OR (resource='leadership.list' AND action IN ('view','create','update','delete') AND legacy_id IS NULL) OR (resource='leadership.term' AND action IN ('view','create','update') AND legacy_id IS NULL) OR (resource='survey' AND action='manage' AND legacy_id IS NULL))) OR EXISTS(SELECT 1 FROM academic_students) OR EXISTS(SELECT 1 FROM academic_dormitories) OR EXISTS(SELECT 1 FROM academic_tracks) OR EXISTS(SELECT 1 FROM academic_classes) THEN RAISE EXCEPTION 'Target contains application data'; END IF;
 IF EXISTS(SELECT 1 FROM legacy_import."Student" s WHERE (s."dormitoryId" IS NOT NULL OR EXISTS (SELECT 1 FROM legacy_import."DormitoryHistory" dh WHERE dh."studentId"=s.id)) AND (s.gender IS NULL OR s.status IS NULL OR s.gender NOT IN ('PUTRA','PUTRI') OR s.status NOT IN ('ACTIVE','INACTIVE','TRANSFERRED','GRADUATED'))) THEN RAISE EXCEPTION 'Student requires reconciliation'; END IF;
END $$;
CREATE TABLE local_migration_batches (id uuid PRIMARY KEY,source_sha256 text NOT NULL,scope text NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),summary jsonb NOT NULL);
CREATE TABLE local_migration_exceptions (batch_id uuid NOT NULL REFERENCES local_migration_batches(id),entity_type text NOT NULL,legacy_id text NOT NULL,reason text NOT NULL,PRIMARY KEY(batch_id,entity_type,legacy_id,reason));
CREATE TEMP TABLE import_batch AS SELECT gen_random_uuid() id;
INSERT INTO identity_roles(id,legacy_id,name,legacy_can_edit) SELECT gen_random_uuid(),id,name,"canEdit" FROM legacy_import."Role";
INSERT INTO identity_users(id,legacy_id,legacy_role_id,role_id,username,display_name,password_hash,must_change_credentials,enabled)
 SELECT gen_random_uuid(),u.id,u."roleId",r.id,u.username,u.name,u.password,u."mustChangeCredentials",false FROM legacy_import."User" u JOIN identity_roles r ON r.legacy_id=u."roleId";
INSERT INTO access_permissions(id,legacy_id,resource,action,legacy_name,label)
 SELECT gen_random_uuid(),id,resource,action,name,label FROM legacy_import."Permission"
 ON CONFLICT (resource, action) DO UPDATE
  SET legacy_id=EXCLUDED.legacy_id,legacy_name=EXCLUDED.legacy_name,label=EXCLUDED.label
  WHERE access_permissions.legacy_id IS NULL;
INSERT INTO academic_dormitories(id,legacy_id,name,group_scope) SELECT gen_random_uuid(),id,name,gender FROM legacy_import."Dormitory" WHERE gender IN ('PUTRA','PUTRI');
INSERT INTO academic_tracks(id,legacy_id,name) SELECT gen_random_uuid(),id,name FROM legacy_import."Track";
INSERT INTO academic_classes(id,legacy_id,name,dormitory_id,track_id)
 SELECT gen_random_uuid(),c.id,c.name,d.id,t.id FROM legacy_import."Class" c JOIN academic_dormitories d ON d.legacy_id=c."dormitoryId" JOIN academic_tracks t ON t.legacy_id=c."trackId";
INSERT INTO access_role_permissions SELECT r.id,p.id FROM legacy_import."RolePermission" s JOIN identity_roles r ON r.legacy_id=s."roleId" JOIN access_permissions p ON p.legacy_id=s.permission_id;
INSERT INTO access_user_overrides SELECT u.id,p.id,s.allow FROM legacy_import."UserPermission" s JOIN identity_users u ON u.legacy_id=s."userId" JOIN access_permissions p ON p.legacy_id=s.permission_id;
-- Group scope is unknown in the source: preserve both sources for review, never active grants.
INSERT INTO access_scope_legacy_role_grants SELECT r.id,d.id FROM legacy_import.role_dormitory s JOIN identity_roles r ON r.legacy_id=s."roleId" JOIN academic_dormitories d ON d.legacy_id=s.dormitory_id;
INSERT INTO access_scope_transition_grants(user_id,dormitory_id,source,source_role_id,active_before)
SELECT u.id,d.id,'user',NULL,false FROM legacy_import."UserDormitory" s JOIN identity_users u ON u.legacy_id=s."userId" JOIN academic_dormitories d ON d.legacy_id=s.dormitory_id
UNION ALL SELECT u.id,d.id,'role',r.id,false FROM legacy_import.role_dormitory s JOIN identity_roles r ON r.legacy_id=s."roleId" JOIN identity_users u ON u.role_id=r.id JOIN academic_dormitories d ON d.legacy_id=s.dormitory_id;
INSERT INTO access_scope_review(user_id,dormitory_id,reason) SELECT DISTINCT user_id,dormitory_id,'GROUP_NOT_ASSIGNED' FROM access_scope_transition_grants;
-- Mirror legacy display: latest STUDYING history. If it does not agree with
-- the student's direct dormitory, do not invent or substitute a placement.
INSERT INTO academic_students(id,legacy_id,nis,external_member_id,name,group_scope,status,dormitory_id,class_id)
SELECT gen_random_uuid(),s.id,s.nis,s.id_anggota,s.name,s.gender,s.status,d.id,CASE WHEN c.dormitory_id=d.id THEN c.id ELSE NULL END
FROM legacy_import."Student" s
LEFT JOIN academic_dormitories d ON d.legacy_id=s."dormitoryId" AND d.group_scope=s.gender
LEFT JOIN LATERAL (SELECT h."classId" FROM legacy_import."History" h WHERE h."studentId"=s.id AND h.status='STUDYING' ORDER BY h."startDate" DESC,h.id LIMIT 1) current_history ON true
LEFT JOIN academic_classes c ON c.legacy_id=current_history."classId"
WHERE s."dormitoryId" IS NOT NULL OR EXISTS (SELECT 1 FROM legacy_import."DormitoryHistory" dh WHERE dh."studentId"=s.id);
INSERT INTO local_migration_batches(id,source_sha256,scope,summary)
 SELECT id, :'source_sha256', 'A0,V0,V0a', jsonb_build_object('students',(SELECT count(*) FROM academic_students),'users',(SELECT count(*) FROM identity_users),'roles',(SELECT count(*) FROM identity_roles),'permissions',(SELECT count(*) FROM access_permissions),'dormitories',(SELECT count(*) FROM academic_dormitories),'tracks',(SELECT count(*) FROM academic_tracks),'classes',(SELECT count(*) FROM academic_classes)) FROM import_batch;
INSERT INTO local_migration_exceptions SELECT b.id,'student',s.id,'NO_DORMITORY' FROM legacy_import."Student" s CROSS JOIN import_batch b WHERE s."dormitoryId" IS NULL AND NOT EXISTS (SELECT 1 FROM legacy_import."DormitoryHistory" dh WHERE dh."studentId"=s.id);
INSERT INTO local_migration_exceptions SELECT b.id,'student',s.id,'DORMITORY_GROUP_MISMATCH_OR_MISSING' FROM legacy_import."Student" s CROSS JOIN import_batch b LEFT JOIN academic_dormitories d ON d.legacy_id=s."dormitoryId" AND d.group_scope=s.gender WHERE s."dormitoryId" IS NOT NULL AND d.id IS NULL;
INSERT INTO local_migration_exceptions SELECT b.id,'student',s.id,'CLASS_PLACEMENT_UNRESOLVED' FROM legacy_import."Student" s CROSS JOIN import_batch b JOIN academic_students t ON t.legacy_id=s.id WHERE t.class_id IS NULL AND EXISTS (SELECT 1 FROM legacy_import."History" h WHERE h."studentId"=s.id AND h.status='STUDYING');
DO $$ BEGIN
 IF (SELECT count(*) FROM identity_roles)<>(SELECT count(*) FROM legacy_import."Role") OR (SELECT count(*) FROM identity_users)<>(SELECT count(*) FROM legacy_import."User") OR (SELECT count(*) FROM access_permissions WHERE legacy_id IS NOT NULL)<>(SELECT count(*) FROM legacy_import."Permission") OR (SELECT count(*) FROM academic_dormitories)<>(SELECT count(*) FROM legacy_import."Dormitory") OR (SELECT count(*) FROM academic_tracks)<>(SELECT count(*) FROM legacy_import."Track") OR (SELECT count(*) FROM academic_classes)<>(SELECT count(*) FROM legacy_import."Class") OR (SELECT count(*) FROM academic_students)<>(SELECT count(*) FROM legacy_import."Student" s WHERE s."dormitoryId" IS NOT NULL OR EXISTS (SELECT 1 FROM legacy_import."DormitoryHistory" dh WHERE dh."studentId"=s.id)) THEN RAISE EXCEPTION 'Entity reconciliation failed'; END IF;
 IF (SELECT count(*) FROM access_role_permissions)<>(SELECT count(*) FROM legacy_import."RolePermission") OR (SELECT count(*) FROM access_user_overrides)<>(SELECT count(*) FROM legacy_import."UserPermission") OR (SELECT count(*) FROM access_scope_legacy_role_grants)<>(SELECT count(*) FROM legacy_import.role_dormitory) OR (SELECT count(*) FROM access_scope_transition_grants WHERE source='user')<>(SELECT count(*) FROM legacy_import."UserDormitory") OR EXISTS(SELECT 1 FROM access_user_dormitories) THEN RAISE EXCEPTION 'Access reconciliation failed'; END IF;
 IF EXISTS(SELECT 1 FROM legacy_import."Role" s LEFT JOIN identity_roles t ON t.legacy_id=s.id WHERE t.id IS NULL OR ROW(t.name,t.legacy_can_edit) IS DISTINCT FROM ROW(s.name,s."canEdit")) THEN RAISE EXCEPTION 'Role field mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM legacy_import."User" s LEFT JOIN identity_users t ON t.legacy_id=s.id LEFT JOIN identity_roles r ON r.legacy_id=s."roleId" WHERE t.id IS NULL OR ROW(t.username,t.display_name,t.password_hash,t.must_change_credentials,t.role_id,t.legacy_role_id) IS DISTINCT FROM ROW(s.username,s.name,s.password,s."mustChangeCredentials",r.id,s."roleId")) THEN RAISE EXCEPTION 'User field mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM legacy_import."Permission" s LEFT JOIN access_permissions t ON t.legacy_id=s.id WHERE t.id IS NULL OR ROW(t.resource,t.action,t.legacy_name,t.label) IS DISTINCT FROM ROW(s.resource,s.action,s.name,s.label)) THEN RAISE EXCEPTION 'Permission field mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM legacy_import."Class" s LEFT JOIN academic_classes t ON t.legacy_id=s.id LEFT JOIN academic_dormitories d ON d.legacy_id=s."dormitoryId" LEFT JOIN academic_tracks f ON f.legacy_id=s."trackId" WHERE t.id IS NULL OR ROW(t.name,t.dormitory_id,t.track_id) IS DISTINCT FROM ROW(s.name,d.id,f.id)) THEN RAISE EXCEPTION 'Class field mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM identity_users WHERE enabled) OR EXISTS(SELECT 1 FROM access_user_groups) THEN RAISE EXCEPTION 'Unexpected account activation'; END IF;
 IF EXISTS(SELECT 1 FROM legacy_import."Student" s JOIN academic_students t ON t.legacy_id=s.id WHERE ROW(t.nis,t.external_member_id,t.name,t.group_scope,t.status) IS DISTINCT FROM ROW(s.nis,s.id_anggota,s.name,s.gender,s.status)) THEN RAISE EXCEPTION 'Student field mismatch'; END IF;
END $$;
DROP SCHEMA legacy_import CASCADE;
COMMIT;

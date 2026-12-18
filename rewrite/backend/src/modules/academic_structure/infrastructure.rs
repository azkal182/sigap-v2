use super::application::{
    ClassUpdateOutcome, CreateDormitoryOutcome, CreateResourceOutcome, DormitoryMutationOutcome,
    Repository, UpdateClass, ValidatedDormitoryQuery, ValidatedQuery,
};
use serde_json::Value;
use sqlx::PgPool;
use uuid::Uuid;

#[derive(Clone)]
pub(crate) struct PgRepository {
    pub pool: PgPool,
}
impl Repository for PgRepository {
    async fn move_dormitory(
        &self,
        c: super::application::MoveDormitory<'_>,
    ) -> Result<super::application::TransferOutcome, ()> {
        use super::application::TransferOutcome;
        use sqlx::Row;
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query(
            "SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE",
        )
        .bind(c.actor)
        .bind(c.session_hash)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|_| ())?;
        let target=sqlx::query("SELECT d.name,d.group_scope FROM academic_dormitories d JOIN identity_users u ON u.id=$1 WHERE d.id=$4 AND u.enabled AND d.id IN (SELECT dormitory_id FROM access_manageable_dormitories(u.id)) AND EXISTS(SELECT 1 FROM identity_sessions ss WHERE ss.user_id=u.id AND ss.token_hash=$2 AND ss.csrf_hash=$3 AND ss.revoked_at IS NULL AND ss.expires_at>now()) AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='student' AND a.action='edit') FOR SHARE OF d").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).bind(c.target_dormitory).fetch_optional(&mut *tx).await.map_err(|_|())?;
        let Some(target) = target else {
            tx.rollback().await.map_err(|_| ())?;
            return Ok(TransferOutcome::NotFound);
        };
        let group: String = target.try_get("group_scope").map_err(|_| ())?;
        let dorm_name: String = target.try_get("name").map_err(|_| ())?;
        let rows=sqlx::query("SELECT s.id,s.class_id,s.dormitory_id FROM academic_students s WHERE s.id=ANY($1) AND s.status='ACTIVE' AND s.group_scope=$2 AND s.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($3)) AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id=s.id) ORDER BY s.id FOR UPDATE OF s").bind(c.students).bind(&group).bind(c.actor).fetch_all(&mut *tx).await.map_err(|_|())?;
        if rows.len() != c.students.len() {
            tx.rollback().await.map_err(|_| ())?;
            return Ok(TransferOutcome::NotFound);
        }
        for row in &rows {
            let student: Uuid = row.try_get("id").map_err(|_| ())?;
            let class: Option<Uuid> = row.try_get("class_id").map_err(|_| ())?;
            let dorm: Option<Uuid> = row.try_get("dormitory_id").map_err(|_| ())?;
            if dorm == Some(c.target_dormitory) {
                tx.rollback().await.map_err(|_| ())?;
                return Ok(TransferOutcome::Conflict);
            }
            let bad:bool=sqlx::query_scalar("SELECT (SELECT count(*) FROM academic_student_dormitory_history WHERE student_id=$1 AND status='ACTIVE' AND end_at IS NULL AND dormitory_id=$3)<>1 OR (SELECT count(*) FROM academic_student_dormitory_history WHERE student_id=$1 AND status='ACTIVE')<>1 OR (SELECT count(*) FROM academic_student_class_history WHERE student_id=$1 AND status='STUDYING')>1 OR ($4::uuid IS NULL AND EXISTS(SELECT 1 FROM academic_student_class_history WHERE student_id=$1 AND status='STUDYING')) OR ($4::uuid IS NOT NULL AND (SELECT count(*) FROM academic_student_class_history WHERE student_id=$1 AND status='STUDYING' AND end_at IS NULL AND class_id=$4)<>1) OR EXISTS(SELECT 1 FROM academic_student_class_history WHERE student_id=$1 AND (start_at::date>$2::text::date OR end_at::date>$2::text::date)) OR EXISTS(SELECT 1 FROM academic_student_dormitory_history WHERE student_id=$1 AND (start_at::date>$2::text::date OR end_at::date>$2::text::date))").bind(student).bind(c.date).bind(dorm).bind(class).fetch_one(&mut *tx).await.map_err(|_|())?;
            if bad {
                tx.rollback().await.map_err(|_| ())?;
                return Ok(TransferOutcome::Conflict);
            }
        }
        for row in rows {
            let student: Uuid = row.try_get("id").map_err(|_| ())?;
            sqlx::query("UPDATE academic_student_class_history SET status='GRADUATED',end_at=$2::text::date::timestamp,end_time_basis='ASIA_JAKARTA' WHERE student_id=$1 AND status='STUDYING'").bind(student).bind(c.date).execute(&mut *tx).await.map_err(|_|())?;
            sqlx::query("UPDATE academic_student_dormitory_history SET status='TRANSFERRED',end_at=$2::text::date::timestamp,end_time_basis='ASIA_JAKARTA' WHERE student_id=$1 AND status='ACTIVE'").bind(student).bind(c.date).execute(&mut *tx).await.map_err(|_|())?;
            sqlx::query("INSERT INTO academic_student_dormitory_history(id,student_id,dormitory_id,start_at,status,dormitory_name_snapshot,time_basis) VALUES($1,$2,$3,$4::text::date::timestamp,'ACTIVE',$5,'ASIA_JAKARTA')").bind(Uuid::new_v4()).bind(student).bind(c.target_dormitory).bind(c.date).bind(&dorm_name).execute(&mut *tx).await.map_err(|_|())?;
            sqlx::query("UPDATE academic_students SET class_id=NULL,dormitory_id=$2 WHERE id=$1")
                .bind(student)
                .bind(c.target_dormitory)
                .execute(&mut *tx)
                .await
                .map_err(|_| ())?;
            sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'enrollment.move_dormitory','success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(student).execute(&mut *tx).await.map_err(|_|())?;
        }
        tx.commit().await.map_err(|_| ())?;
        Ok(TransferOutcome::Updated)
    }
    async fn sks_reconciliation(
        &self,
        actor: Uuid,
        request: Uuid,
        q: &ValidatedQuery,
    ) -> Result<Option<(Vec<Value>, i64)>, ()> {
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND u.all_dormitories AND (SELECT count(*) FROM access_user_groups g WHERE g.user_id=u.id)=2 AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory' AND a.action='view'))").bind(actor).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !allowed {
            sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'sks.reconciliation','denied')").bind(Uuid::new_v4()).bind(actor).bind(request).execute(&mut *tx).await.map_err(|_|())?;
            tx.commit().await.map_err(|_| ())?;
            return Ok(None);
        }
        let condition = "v.deleted_at IS NULL AND (v.time_basis='LEGACY_UNKNOWN' OR (v.valid_to IS NOT NULL AND v.valid_to<v.valid_from) OR v.track_id IS NULL OR v.sks_key IS NULL OR v.sks_key='') AND ($1='' OR position(lower($1) in lower(v.name))>0)";
        let total: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "SELECT count(*) FROM academic_sks_versions v WHERE {condition}"
        )))
        .bind(&q.search)
        .fetch_one(&mut *tx)
        .await
        .map_err(|_| ())?;
        let items:Vec<Value>=sqlx::query_scalar(sqlx::AssertSqlSafe(format!(r#"SELECT json_build_object('id',v.id,'trackId',v.track_id,'name',v.name,'sksKey',v.sks_key,'validFrom',to_char(v.valid_from,'YYYY-MM-DD"T"HH24:MI:SS.US'),'validTo',CASE WHEN v.valid_to IS NULL THEN NULL ELSE to_char(v.valid_to,'YYYY-MM-DD"T"HH24:MI:SS.US') END,'timeBasis',v.time_basis,'invalidInterval',v.valid_to IS NOT NULL AND v.valid_to<v.valid_from,'missingTrack',v.track_id IS NULL,'missingKey',v.sks_key IS NULL OR v.sks_key='') FROM academic_sks_versions v WHERE {condition} ORDER BY v.name,v.id LIMIT $2 OFFSET $3"#))).bind(&q.search).bind(q.limit).bind(q.offset).fetch_all(&mut *tx).await.map_err(|_|())?;
        sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'sks.reconciliation','success')").bind(Uuid::new_v4()).bind(actor).bind(request).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(Some((items, total)))
    }
    async fn version_sks(
        &self,
        c: super::application::VersionSks<'_>,
    ) -> Result<super::application::VersionOutcome, ()> {
        use super::application::VersionOutcome;
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query(
            "SELECT pg_advisory_xact_lock(hashtextextended('sigap-academic-structure-v1',0))",
        )
        .execute(&mut *tx)
        .await
        .map_err(|_| ())?;
        sqlx::query(
            "SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE",
        )
        .bind(c.actor)
        .bind(c.session_hash)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|_| ())?;
        let track: Option<(Option<Uuid>,)> =
            sqlx::query_as("SELECT track_id FROM academic_sks_versions WHERE id=$1 FOR UPDATE")
                .bind(c.id)
                .fetch_optional(&mut *tx)
                .await
                .map_err(|_| ())?;
        let allowed: bool = if let Some((track,)) = track {
            sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM identity_sessions s WHERE s.user_id=u.id AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>now()) AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory' AND a.action='edit') AND (((EXISTS(SELECT 1 FROM academic_dormitory_tracks WHERE track_id=$4) OR EXISTS(SELECT 1 FROM academic_classes WHERE track_id=$4)) AND NOT EXISTS ((SELECT dormitory_id FROM academic_dormitory_tracks WHERE track_id=$4 UNION SELECT dormitory_id FROM academic_classes WHERE track_id=$4) EXCEPT (SELECT dormitory_id FROM access_manageable_dormitories(u.id)))) OR (NOT EXISTS(SELECT 1 FROM academic_dormitory_tracks WHERE track_id=$4) AND NOT EXISTS(SELECT 1 FROM academic_classes WHERE track_id=$4) AND u.all_dormitories AND (SELECT count(*) FROM access_user_groups g WHERE g.user_id=u.id)=2)))").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).bind(track).fetch_one(&mut *tx).await.map_err(|_|())?
        } else {
            false
        };
        if !allowed {
            tx.rollback().await.map_err(|_| ())?;
            return Ok(VersionOutcome::NotFound);
        }
        let valid:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM academic_sks_versions v WHERE v.id=$1 AND v.track_id IS NOT NULL AND v.sks_key IS NOT NULL AND v.sks_key<>'' AND v.time_basis='ASIA_JAKARTA' AND v.deleted_at IS NULL AND v.valid_from<$2::text::date::timestamp AND (v.valid_to IS NULL OR v.valid_to >= $2::text::date::timestamp) AND NOT EXISTS(SELECT 1 FROM academic_sks_versions x WHERE x.id<>v.id AND x.track_id=v.track_id AND x.sks_key=v.sks_key AND (x.time_basis='LEGACY_UNKNOWN' OR (x.deleted_at IS NULL AND x.valid_to IS NOT NULL AND x.valid_to<x.valid_from) OR (x.deleted_at IS NULL AND (v.valid_to IS NULL OR x.valid_from<=v.valid_to) AND (x.valid_to IS NULL OR x.valid_to >= $2::text::date::timestamp)))))").bind(c.id).bind(c.start).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !valid {
            tx.rollback().await.map_err(|_| ())?;
            return Ok(VersionOutcome::Conflict);
        }
        let id = Uuid::new_v4();
        sqlx::query("INSERT INTO academic_sks_versions(id,track_id,name,sks_key,passing_grade,valid_from,valid_to,time_basis) SELECT $1,track_id,$2,sks_key,$3,$4::text::date::timestamp,valid_to,'ASIA_JAKARTA' FROM academic_sks_versions WHERE id=$5").bind(id).bind(c.name.trim()).bind(c.grade).bind(c.start).bind(c.id).execute(&mut *tx).await.map_err(|_|())?;
        sqlx::query("UPDATE academic_sks_versions SET valid_to=$2::text::date::timestamp - interval '1 microsecond' WHERE id=$1").bind(c.id).bind(c.start).execute(&mut *tx).await.map_err(|_|())?;
        sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'sks.version','success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(id).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(VersionOutcome::Created(id))
    }
    async fn archive_sks(&self, c: super::application::ArchiveSks<'_>) -> Result<bool, ()> {
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query(
            "SELECT pg_advisory_xact_lock(hashtextextended('sigap-academic-structure-v1',0))",
        )
        .execute(&mut *tx)
        .await
        .map_err(|_| ())?;
        sqlx::query(
            "SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE",
        )
        .bind(c.actor)
        .bind(c.session_hash)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|_| ())?;
        let record: Option<(Option<Uuid>,)> =
            sqlx::query_as("SELECT track_id FROM academic_sks_versions WHERE id=$1 FOR UPDATE")
                .bind(c.id)
                .fetch_optional(&mut *tx)
                .await
                .map_err(|_| ())?;
        let allowed: bool = if let Some((track,)) = record {
            sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM identity_sessions s WHERE s.user_id=u.id AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>now()) AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory' AND a.action='edit') AND (((EXISTS(SELECT 1 FROM academic_dormitory_tracks WHERE track_id=$4) OR EXISTS(SELECT 1 FROM academic_classes WHERE track_id=$4)) AND NOT EXISTS ((SELECT dormitory_id FROM academic_dormitory_tracks WHERE track_id=$4 UNION SELECT dormitory_id FROM academic_classes WHERE track_id=$4) EXCEPT (SELECT dormitory_id FROM access_manageable_dormitories(u.id)))) OR (NOT EXISTS(SELECT 1 FROM academic_dormitory_tracks WHERE track_id=$4) AND NOT EXISTS(SELECT 1 FROM academic_classes WHERE track_id=$4) AND u.all_dormitories AND (SELECT count(*) FROM access_user_groups g WHERE g.user_id=u.id)=2)))").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).bind(track).fetch_one(&mut *tx).await.map_err(|_|())?
        } else {
            false
        };
        if allowed {
            sqlx::query("UPDATE academic_sks_versions SET deleted_time_basis=CASE WHEN deleted_at IS NULL THEN 'ASIA_JAKARTA' ELSE deleted_time_basis END,deleted_at=COALESCE(deleted_at,now() AT TIME ZONE 'Asia/Jakarta') WHERE id=$1").bind(c.id).execute(&mut *tx).await.map_err(|_|())?;
        }
        sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'sks.archive',$4,$5)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(if allowed{"success"}else{"denied"}).bind(if allowed{Some(c.id)}else{None}).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(allowed)
    }
    async fn link_track(
        &self,
        c: super::application::LinkTrack<'_>,
    ) -> Result<super::application::TransferOutcome, ()> {
        use super::application::TransferOutcome;
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query(
            "SELECT pg_advisory_xact_lock(hashtextextended('sigap-academic-structure-v1',0))",
        )
        .execute(&mut *tx)
        .await
        .map_err(|_| ())?;
        sqlx::query(
            "SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE",
        )
        .bind(c.actor)
        .bind(c.session_hash)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|_| ())?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM identity_sessions s WHERE s.user_id=u.id AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>now()) AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory' AND a.action='edit') AND $4 IN (SELECT dormitory_id FROM access_manageable_dormitories(u.id)) AND EXISTS(SELECT 1 FROM academic_tracks t WHERE t.id=$5) AND (EXISTS(SELECT 1 FROM academic_dormitory_tracks WHERE track_id=$5) OR EXISTS(SELECT 1 FROM academic_classes WHERE track_id=$5) OR (u.all_dormitories AND (SELECT count(*) FROM access_user_groups g WHERE g.user_id=u.id)=2)) AND NOT EXISTS ((SELECT dormitory_id FROM academic_dormitory_tracks WHERE track_id=$5 UNION SELECT dormitory_id FROM academic_classes WHERE track_id=$5) EXCEPT (SELECT dormitory_id FROM access_manageable_dormitories(u.id))))").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).bind(c.dormitory).bind(c.track).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !allowed {
            tx.rollback().await.map_err(|_| ())?;
            return Ok(TransferOutcome::NotFound);
        }
        let exists:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM academic_dormitory_tracks WHERE dormitory_id=$1 AND track_id=$2)").bind(c.dormitory).bind(c.track).fetch_one(&mut *tx).await.map_err(|_|())?;
        if c.reorder {
            if !exists {
                tx.rollback().await.map_err(|_| ())?;
                return Ok(TransferOutcome::NotFound);
            }
            let row: (i64,i64,i32,i32) = sqlx::query_as("SELECT count(*),count(DISTINCT level),COALESCE(min(level),0),COALESCE(max(level),0) FROM academic_dormitory_tracks WHERE dormitory_id=$1").bind(c.dormitory).fetch_one(&mut *tx).await.map_err(|_|())?;
            if row.0 != row.1 || row.2 != 1 || i64::from(row.3) != row.0 {
                tx.rollback().await.map_err(|_| ())?;
                return Ok(TransferOutcome::Conflict);
            }
            let old: i32 = sqlx::query_scalar(
                "SELECT level FROM academic_dormitory_tracks WHERE dormitory_id=$1 AND track_id=$2",
            )
            .bind(c.dormitory)
            .bind(c.track)
            .fetch_one(&mut *tx)
            .await
            .map_err(|_| ())?;
            let level = i64::from(c.level.unwrap_or(1)).min(row.0) as i32;
            if level < old {
                sqlx::query("UPDATE academic_dormitory_tracks SET level=level+1 WHERE dormitory_id=$1 AND level >= $2 AND level < $3").bind(c.dormitory).bind(level).bind(old).execute(&mut *tx).await.map_err(|_|())?;
            }
            if level > old {
                sqlx::query("UPDATE academic_dormitory_tracks SET level=level-1 WHERE dormitory_id=$1 AND level > $2 AND level <= $3").bind(c.dormitory).bind(old).bind(level).execute(&mut *tx).await.map_err(|_|())?;
            }
            sqlx::query("UPDATE academic_dormitory_tracks SET level=$3 WHERE dormitory_id=$1 AND track_id=$2").bind(c.dormitory).bind(c.track).bind(level).execute(&mut *tx).await.map_err(|_|())?;
        } else if let Some(requested) = c.level {
            if exists {
                tx.rollback().await.map_err(|_| ())?;
                return Ok(TransferOutcome::Conflict);
            }
            let count: i64 = sqlx::query_scalar(
                "SELECT count(*) FROM academic_dormitory_tracks WHERE dormitory_id=$1",
            )
            .bind(c.dormitory)
            .fetch_one(&mut *tx)
            .await
            .map_err(|_| ())?;
            let level = i64::from(requested).min(count + 1) as i32;
            sqlx::query("UPDATE academic_dormitory_tracks SET level=level+1 WHERE dormitory_id=$1 AND level >= $2").bind(c.dormitory).bind(level).execute(&mut *tx).await.map_err(|_|())?;
            sqlx::query("INSERT INTO academic_dormitory_tracks(dormitory_id,track_id,level) VALUES($1,$2,$3)").bind(c.dormitory).bind(c.track).bind(level).execute(&mut *tx).await.map_err(|_|())?;
        } else {
            if !exists {
                tx.rollback().await.map_err(|_| ())?;
                return Ok(TransferOutcome::NotFound);
            }
            let in_use:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM academic_classes WHERE dormitory_id=$1 AND track_id=$2)").bind(c.dormitory).bind(c.track).fetch_one(&mut *tx).await.map_err(|_|())?;
            if in_use {
                tx.rollback().await.map_err(|_| ())?;
                return Ok(TransferOutcome::Conflict);
            }
            let removed_level: i32 = sqlx::query_scalar(
                "SELECT level FROM academic_dormitory_tracks WHERE dormitory_id=$1 AND track_id=$2",
            )
            .bind(c.dormitory)
            .bind(c.track)
            .fetch_one(&mut *tx)
            .await
            .map_err(|_| ())?;
            sqlx::query(
                "DELETE FROM academic_dormitory_tracks WHERE dormitory_id=$1 AND track_id=$2",
            )
            .bind(c.dormitory)
            .bind(c.track)
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
            sqlx::query("UPDATE academic_dormitory_tracks SET level=level-1 WHERE dormitory_id=$1 AND level>$2").bind(c.dormitory).bind(removed_level).execute(&mut *tx).await.map_err(|_|())?;
        }
        sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,$4,'success',$5)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(if c.reorder{"track.reorder"}else if c.level.is_some(){"track.attach"}else{"track.detach"}).bind(c.track).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(TransferOutcome::Updated)
    }
    async fn audit_denied(&self, actor: Uuid, request: Uuid, action: &str) -> Result<(), ()> {
        sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,$4,'denied')").bind(Uuid::new_v4()).bind(actor).bind(request).bind(action).execute(&self.pool).await.map(|_|()).map_err(|_|())
    }
    async fn create_sks(&self, c: super::application::CreateSks<'_>) -> Result<Option<Uuid>, ()> {
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query(
            "SELECT pg_advisory_xact_lock(hashtextextended('sigap-academic-structure-v1',0))",
        )
        .execute(&mut *tx)
        .await
        .map_err(|_| ())?;
        sqlx::query(
            "SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE",
        )
        .bind(c.actor)
        .bind(c.session_hash)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|_| ())?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM identity_sessions s WHERE s.user_id=u.id AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>now()) AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory' AND a.action='edit') AND EXISTS(SELECT 1 FROM academic_tracks t WHERE t.id=$4) AND (((EXISTS(SELECT 1 FROM academic_dormitory_tracks WHERE track_id=$4) OR EXISTS(SELECT 1 FROM academic_classes WHERE track_id=$4)) AND NOT EXISTS ((SELECT dormitory_id FROM academic_dormitory_tracks WHERE track_id=$4 UNION SELECT dormitory_id FROM academic_classes WHERE track_id=$4) EXCEPT (SELECT dormitory_id FROM access_manageable_dormitories(u.id)))) OR (NOT EXISTS(SELECT 1 FROM academic_dormitory_tracks WHERE track_id=$4) AND NOT EXISTS(SELECT 1 FROM academic_classes WHERE track_id=$4) AND u.all_dormitories AND (SELECT count(*) FROM access_user_groups g WHERE g.user_id=u.id)=2)))").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).bind(c.track).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !allowed {
            sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'sks.create','denied')").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).execute(&mut *tx).await.map_err(|_|())?;
            tx.commit().await.map_err(|_| ())?;
            return Ok(None);
        }
        let id = Uuid::new_v4();
        sqlx::query("INSERT INTO academic_sks_versions(id,track_id,name,sks_key,passing_grade,valid_from,valid_to,time_basis) VALUES($1,$2,$3,$4,$5,$6::text::date::timestamp,$7::text::date::timestamp,'ASIA_JAKARTA')").bind(id).bind(c.track).bind(c.name.trim()).bind(id.to_string()).bind(c.grade).bind(c.start).bind(c.end).execute(&mut *tx).await.map_err(|_|())?;
        sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'sks.create','success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(id).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(Some(id))
    }
    async fn update_class(&self, c: UpdateClass<'_>) -> Result<ClassUpdateOutcome, ()> {
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query(
            "SELECT pg_advisory_xact_lock(hashtextextended('sigap-academic-structure-v1',0))",
        )
        .execute(&mut *tx)
        .await
        .map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-homeroom-write-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query(
            "SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE",
        )
        .bind(c.actor)
        .bind(c.session_hash)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|_| ())?;
        let found: Option<(Uuid, Uuid)> = sqlx::query_as("SELECT cl.id, cl.dormitory_id FROM academic_classes cl JOIN identity_users u ON u.id=$1 WHERE cl.id=$4 AND u.enabled AND cl.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories(u.id)) AND EXISTS(SELECT 1 FROM identity_sessions ss WHERE ss.user_id=u.id AND ss.token_hash=$2 AND ss.csrf_hash=$3 AND ss.revoked_at IS NULL AND ss.expires_at>now()) AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory' AND a.action='edit') FOR UPDATE OF cl").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).bind(c.id).fetch_optional(&mut *tx).await.map_err(|_|())?;
        let Some((_, dormitory_id)) = found else {
            tx.rollback().await.map_err(|_| ())?;
            return Ok(ClassUpdateOutcome::NotFound);
        };
        if !c.active {
            let in_use: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM academic_students WHERE class_id=$1 AND status='ACTIVE') OR EXISTS(SELECT 1 FROM academic_student_class_history WHERE class_id=$1 AND status='STUDYING' AND end_at IS NULL)").bind(c.id).fetch_one(&mut *tx).await.map_err(|_|())?;
            if in_use {
                tx.rollback().await.map_err(|_| ())?;
                return Ok(ClassUpdateOutcome::ConflictActiveStudents);
            }
        }
        if let Some(Some(teacher_id)) = c.homeroom_teacher_id {
            let valid_teacher: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM academic_teachers t JOIN academic_teacher_dormitories td ON td.teacher_id=t.id WHERE t.id=$1 AND t.active IS TRUE AND td.dormitory_id=$2 FOR SHARE OF t, td)",
            )
            .bind(teacher_id)
            .bind(dormitory_id)
            .fetch_one(&mut *tx)
            .await
            .map_err(|_| ())?;
            if !valid_teacher {
                tx.rollback().await.map_err(|_| ())?;
                return Ok(ClassUpdateOutcome::NotFound);
            }
            let busy: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM academic_class_homeroom_assignments WHERE teacher_id=$1 AND class_id<>$2 AND valid_to IS NULL)",
            )
            .bind(teacher_id)
            .bind(c.id)
            .fetch_one(&mut *tx)
            .await
            .map_err(|_| ())?;
            if busy {
                tx.rollback().await.map_err(|_| ())?;
                return Ok(ClassUpdateOutcome::ConflictTeacherBusy);
            }
        }
        sqlx::query("UPDATE academic_classes SET name=$2,teacher_name=$3,active=$4 WHERE id=$1")
            .bind(c.id)
            .bind(c.name.trim())
            .bind(c.teacher.map(str::trim))
            .bind(c.active)
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        match c.homeroom_teacher_id {
            Some(Some(teacher_id)) => {
                let current: Option<(Uuid, Uuid)> = sqlx::query_as(
                    "SELECT id, teacher_id FROM academic_class_homeroom_assignments WHERE class_id=$1 AND valid_to IS NULL FOR UPDATE",
                )
                .bind(c.id)
                .fetch_optional(&mut *tx)
                .await
                .map_err(|_| ())?;
                if current.is_none_or(|(_, cur)| cur != teacher_id) {
                    if let Some((old_id, _)) = current {
                        sqlx::query("UPDATE academic_class_homeroom_assignments SET valid_to=clock_timestamp() WHERE id=$1")
                            .bind(old_id)
                            .execute(&mut *tx)
                            .await
                            .map_err(|_| ())?;
                    }
                    sqlx::query("INSERT INTO academic_class_homeroom_assignments(id,class_id,teacher_id,valid_from) VALUES($1,$2,$3,clock_timestamp())")
                        .bind(Uuid::new_v4())
                        .bind(c.id)
                        .bind(teacher_id)
                        .execute(&mut *tx)
                        .await
                        .map_err(|_| ())?;
                    sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'homeroom.assign','success',$4)")
                        .bind(Uuid::new_v4())
                        .bind(c.actor)
                        .bind(c.request)
                        .bind(c.id)
                        .execute(&mut *tx)
                        .await
                        .map_err(|_| ())?;
                }
            }
            Some(None) => {
                let closed: Option<Uuid> = sqlx::query_scalar(
                    "UPDATE academic_class_homeroom_assignments SET valid_to=clock_timestamp() WHERE class_id=$1 AND valid_to IS NULL RETURNING id",
                )
                .bind(c.id)
                .fetch_optional(&mut *tx)
                .await
                .map_err(|_| ())?;
                if closed.is_some() {
                    sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'homeroom.close','success',$4)")
                        .bind(Uuid::new_v4())
                        .bind(c.actor)
                        .bind(c.request)
                        .bind(c.id)
                        .execute(&mut *tx)
                        .await
                        .map_err(|_| ())?;
                }
            }
            None if !c.active => {
                let closed: Option<Uuid> = sqlx::query_scalar(
                    "UPDATE academic_class_homeroom_assignments SET valid_to=clock_timestamp() WHERE class_id=$1 AND valid_to IS NULL RETURNING id",
                )
                .bind(c.id)
                .fetch_optional(&mut *tx)
                .await
                .map_err(|_| ())?;
                if closed.is_some() {
                    sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'homeroom.close','success',$4)")
                        .bind(Uuid::new_v4())
                        .bind(c.actor)
                        .bind(c.request)
                        .bind(c.id)
                        .execute(&mut *tx)
                        .await
                        .map_err(|_| ())?;
                }
            }
            None => {}
        }
        sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'class.update','success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(c.id).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(ClassUpdateOutcome::Updated)
    }
    async fn create_resource(
        &self,
        c: super::application::CreateResource<'_>,
    ) -> Result<CreateResourceOutcome, ()> {
        use super::application::ResourceKind;
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query(
            "SELECT pg_advisory_xact_lock(hashtextextended('sigap-academic-structure-v1',0))",
        )
        .execute(&mut *tx)
        .await
        .map_err(|_| ())?;
        if matches!(c.kind, ResourceKind::Class) && c.homeroom_teacher_id.is_some() {
            sqlx::query(
                "SELECT pg_advisory_xact_lock(hashtextextended('sigap-homeroom-write-v1',0))",
            )
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        }
        sqlx::query(
            "SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE",
        )
        .bind(c.actor)
        .bind(c.session_hash)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|_| ())?;
        let common = "u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM identity_sessions s WHERE s.user_id=u.id AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>now()) AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory' AND a.action='edit')";
        let scope = match c.kind {
            ResourceKind::Subject => {
                "EXISTS(SELECT 1 FROM academic_tracks t WHERE t.id=$4) AND ((EXISTS(SELECT 1 FROM academic_dormitory_tracks WHERE track_id=$4) OR EXISTS(SELECT 1 FROM academic_classes WHERE track_id=$4)) AND NOT EXISTS ((SELECT dormitory_id FROM academic_dormitory_tracks WHERE track_id=$4 UNION SELECT dormitory_id FROM academic_classes WHERE track_id=$4) EXCEPT (SELECT dormitory_id FROM access_manageable_dormitories(u.id))) OR (NOT EXISTS(SELECT 1 FROM academic_dormitory_tracks WHERE track_id=$4) AND NOT EXISTS(SELECT 1 FROM academic_classes WHERE track_id=$4) AND u.all_dormitories AND (SELECT count(*) FROM access_user_groups g WHERE g.user_id=u.id)=2))"
            }
            _ => "$4 IN (SELECT dormitory_id FROM access_manageable_dormitories(u.id))",
        };
        let q = format!("SELECT EXISTS(SELECT 1 FROM identity_users u WHERE {common} AND {scope})");
        let mut allowed: bool = sqlx::query_scalar(sqlx::AssertSqlSafe(q))
            .bind(c.actor)
            .bind(c.session_hash)
            .bind(c.csrf_hash)
            .bind(c.parent)
            .fetch_one(&mut *tx)
            .await
            .map_err(|_| ())?;
        if allowed && matches!(c.kind, ResourceKind::Class) {
            allowed=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM academic_dormitory_tracks WHERE dormitory_id=$1 AND track_id=$2)").bind(c.parent).bind(c.track).fetch_one(&mut *tx).await.map_err(|_|())?;
        }
        let action = match c.kind {
            ResourceKind::Track => "track.create",
            ResourceKind::Class => "class.create",
            ResourceKind::Subject => "subject.create",
        };
        if !allowed {
            sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,$4,'denied')").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(action).execute(&mut *tx).await.map_err(|_|())?;
            tx.commit().await.map_err(|_| ())?;
            return Ok(CreateResourceOutcome::Forbidden);
        }
        if matches!(c.kind, ResourceKind::Class)
            && let Some(teacher_id) = c.homeroom_teacher_id
        {
            let valid_teacher: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM academic_teachers t JOIN academic_teacher_dormitories td ON td.teacher_id=t.id WHERE t.id=$1 AND t.active IS TRUE AND td.dormitory_id=$2 FOR SHARE OF t, td)",
            )
            .bind(teacher_id)
            .bind(c.parent)
            .fetch_one(&mut *tx)
            .await
            .map_err(|_| ())?;
            if !valid_teacher {
                sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,$4,'denied')")
                    .bind(Uuid::new_v4())
                    .bind(c.actor)
                    .bind(c.request)
                    .bind(action)
                    .execute(&mut *tx)
                    .await
                    .map_err(|_| ())?;
                tx.commit().await.map_err(|_| ())?;
                return Ok(CreateResourceOutcome::Forbidden);
            }
            let busy: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM academic_class_homeroom_assignments WHERE teacher_id=$1 AND valid_to IS NULL)",
            )
            .bind(teacher_id)
            .fetch_one(&mut *tx)
            .await
            .map_err(|_| ())?;
            if busy {
                sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,$4,'denied')")
                    .bind(Uuid::new_v4())
                    .bind(c.actor)
                    .bind(c.request)
                    .bind(action)
                    .execute(&mut *tx)
                    .await
                    .map_err(|_| ())?;
                tx.commit().await.map_err(|_| ())?;
                return Ok(CreateResourceOutcome::ConflictTeacherBusy);
            }
        }
        let id = Uuid::new_v4();
        match c.kind {
            ResourceKind::Track => {
                let count: i64 = sqlx::query_scalar(
                    "SELECT count(*) FROM academic_dormitory_tracks WHERE dormitory_id=$1",
                )
                .bind(c.parent)
                .fetch_one(&mut *tx)
                .await
                .map_err(|_| ())?;
                let level = i64::from(c.level.unwrap_or(1)).min(count + 1) as i32;
                sqlx::query("UPDATE academic_dormitory_tracks SET level=level+1 WHERE dormitory_id=$1 AND level >= $2").bind(c.parent).bind(level).execute(&mut *tx).await.map_err(|_|())?;
                sqlx::query(
                    "INSERT INTO academic_tracks(id,name,target_days,level) VALUES($1,$2,$3,0)",
                )
                .bind(id)
                .bind(c.name.trim())
                .bind(c.target_days)
                .execute(&mut *tx)
                .await
                .map_err(|_| ())?;
                sqlx::query("INSERT INTO academic_dormitory_tracks(dormitory_id,track_id,level) VALUES($1,$2,$3)").bind(c.parent).bind(id).bind(level).execute(&mut *tx).await.map_err(|_|())?;
            }
            ResourceKind::Class => {
                sqlx::query("INSERT INTO academic_classes(id,name,dormitory_id,track_id,active,teacher_name) VALUES($1,$2,$3,$4,true,$5)").bind(id).bind(c.name.trim()).bind(c.parent).bind(c.track).bind(c.teacher.map(str::trim)).execute(&mut *tx).await.map_err(|_|())?;
                if let Some(teacher_id) = c.homeroom_teacher_id {
                    sqlx::query("INSERT INTO academic_class_homeroom_assignments(id,class_id,teacher_id,valid_from) VALUES($1,$2,$3,clock_timestamp())")
                        .bind(Uuid::new_v4())
                        .bind(id)
                        .bind(teacher_id)
                        .execute(&mut *tx)
                        .await
                        .map_err(|_| ())?;
                    sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'homeroom.assign','success',$4)")
                        .bind(Uuid::new_v4())
                        .bind(c.actor)
                        .bind(c.request)
                        .bind(id)
                        .execute(&mut *tx)
                        .await
                        .map_err(|_| ())?;
                }
            }
            ResourceKind::Subject => {
                sqlx::query("INSERT INTO academic_subjects(id,track_id,name) VALUES($1,$2,$3)")
                    .bind(id)
                    .bind(c.parent)
                    .bind(c.name.trim())
                    .execute(&mut *tx)
                    .await
                    .map_err(|_| ())?;
            }
        }
        sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,$4,'success',$5)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(action).bind(id).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(CreateResourceOutcome::Created(id))
    }
    async fn update_shared(&self, c: super::application::UpdateShared<'_>) -> Result<bool, ()> {
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query(
            "SELECT pg_advisory_xact_lock(hashtextextended('sigap-academic-structure-v1',0))",
        )
        .execute(&mut *tx)
        .await
        .map_err(|_| ())?;
        sqlx::query(
            "SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE",
        )
        .bind(c.actor)
        .bind(c.session_hash)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|_| ())?;
        let track: Option<Uuid> = if c.subject {
            sqlx::query_scalar("SELECT track_id FROM academic_subjects WHERE id=$1 FOR UPDATE")
                .bind(c.id)
                .fetch_optional(&mut *tx)
                .await
                .map_err(|_| ())?
        } else {
            sqlx::query_scalar("SELECT id FROM academic_tracks WHERE id=$1 FOR UPDATE")
                .bind(c.id)
                .fetch_optional(&mut *tx)
                .await
                .map_err(|_| ())?
        };
        let allowed: bool = if let Some(t) = track {
            sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM identity_sessions s WHERE s.user_id=u.id AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>now()) AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory' AND a.action='edit') AND (((EXISTS(SELECT 1 FROM academic_dormitory_tracks dt WHERE dt.track_id=$4) OR EXISTS(SELECT 1 FROM academic_classes c WHERE c.track_id=$4)) AND NOT EXISTS ((SELECT dormitory_id FROM academic_dormitory_tracks WHERE track_id=$4 UNION SELECT dormitory_id FROM academic_classes WHERE track_id=$4) EXCEPT (SELECT dormitory_id FROM access_manageable_dormitories(u.id)))) OR (NOT EXISTS(SELECT 1 FROM academic_dormitory_tracks dt WHERE dt.track_id=$4) AND NOT EXISTS(SELECT 1 FROM academic_classes c WHERE c.track_id=$4) AND u.all_dormitories AND (SELECT count(*) FROM access_user_groups g WHERE g.user_id=u.id)=2)))").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).bind(t).fetch_one(&mut *tx).await.map_err(|_|())?
        } else {
            false
        };
        if allowed {
            if c.subject {
                sqlx::query("UPDATE academic_subjects SET name=$2 WHERE id=$1")
                    .bind(c.id)
                    .bind(c.name.trim())
                    .execute(&mut *tx)
                    .await
                    .map_err(|_| ())?;
            } else {
                sqlx::query("UPDATE academic_tracks SET name=$2,target_days=$3 WHERE id=$1")
                    .bind(c.id)
                    .bind(c.name.trim())
                    .bind(c.target_days)
                    .execute(&mut *tx)
                    .await
                    .map_err(|_| ())?;
            }
        }
        sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,$4,$5,$6)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(if c.subject{"subject.update"}else{"track.update"}).bind(if allowed{"success"}else{"denied"}).bind(if allowed{Some(c.id)}else{None}).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(allowed)
    }
    async fn dormitory_structure(
        &self,
        actor: Uuid,
        request: Uuid,
        id: Uuid,
    ) -> Result<Option<Value>, ()> {
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        let value:Option<Value>=sqlx::query_scalar(r#"SELECT json_build_object('id',d.id,'name',d.name,'groupScope',d.group_scope,'level',d.level,'tracks',COALESCE((SELECT json_agg(json_build_object('id',t.id,'name',t.name,'targetDays',t.target_days,'level',t.level,'dormitoryLevel',dt.level,
            'classes',COALESCE((SELECT json_agg(json_build_object('id',c.id,'name',c.name,'active',c.active,'teacherName',c.teacher_name,'homeroomTeacherId',ha.teacher_id,'homeroomTeacherName',ht.name) ORDER BY c.name,c.id) FROM academic_classes c LEFT JOIN academic_class_homeroom_assignments ha ON ha.class_id=c.id AND ha.valid_to IS NULL LEFT JOIN academic_teachers ht ON ht.id=ha.teacher_id WHERE c.dormitory_id=d.id AND c.track_id=t.id),'[]'::json),
            'subjects',COALESCE((SELECT json_agg(json_build_object('id',x.id,'name',x.name) ORDER BY x.name,x.id) FROM academic_subjects x WHERE x.track_id=t.id),'[]'::json),
            'sks',COALESCE((SELECT json_agg(json_build_object('id',v.id,'name',v.name,'sksKey',v.sks_key,'passingGrade',v.passing_grade,'validFrom',to_char(v.valid_from,'YYYY-MM-DD"T"HH24:MI:SS.US'),'validTo',CASE WHEN v.valid_to IS NULL THEN NULL ELSE to_char(v.valid_to,'YYYY-MM-DD"T"HH24:MI:SS.US') END,'deletedAt',CASE WHEN v.deleted_at IS NULL THEN NULL ELSE to_char(v.deleted_at,'YYYY-MM-DD"T"HH24:MI:SS.US') END,'timeBasis',v.time_basis,'deletedTimeBasis',v.deleted_time_basis,'invalidInterval',v.valid_to IS NOT NULL AND v.valid_to<v.valid_from) ORDER BY v.name,v.valid_from,v.id) FROM academic_sks_versions v WHERE v.track_id=t.id),'[]'::json)) ORDER BY dt.level,t.name,t.id) FROM academic_dormitory_tracks dt JOIN academic_tracks t ON t.id=dt.track_id WHERE dt.dormitory_id=d.id),'[]'::json))
            FROM academic_dormitories d JOIN identity_users u ON u.id=$1 WHERE d.id=$2 AND u.enabled AND d.id IN (SELECT dormitory_id FROM access_manageable_dormitories(u.id)) AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory' AND a.action='view')"#).bind(actor).bind(id).fetch_optional(&mut *tx).await.map_err(|_|())?;
        sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'structure.detail',$4,$5)").bind(Uuid::new_v4()).bind(actor).bind(request).bind(if value.is_some(){"success"}else{"denied"}).bind(if value.is_some(){Some(id)}else{None}).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(value)
    }
    async fn available_tracks(
        &self,
        actor: Uuid,
        request: Uuid,
        dormitory: Uuid,
    ) -> Result<Option<Vec<Value>>, ()> {
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        let allowed: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM identity_users u JOIN academic_dormitories d ON d.id=$2 WHERE u.id=$1 AND u.enabled AND d.id IN (SELECT dormitory_id FROM access_manageable_dormitories(u.id)) AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory' AND a.action='edit'))",
        )
        .bind(actor)
        .bind(dormitory)
        .fetch_one(&mut *tx)
        .await
        .map_err(|_| ())?;
        if !allowed {
            sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'track.available_list','denied')")
                .bind(Uuid::new_v4())
                .bind(actor)
                .bind(request)
                .execute(&mut *tx)
                .await
                .map_err(|_| ())?;
            tx.commit().await.map_err(|_| ())?;
            return Ok(None);
        }
        let tracks: Vec<Value> = sqlx::query_scalar(
            r#"SELECT json_build_object(
                'id', t.id,
                'name', t.name,
                'targetDays', t.target_days,
                'level', t.level,
                'attachedDormitoryNames', COALESCE(
                    (SELECT json_agg(d.name ORDER BY COALESCE(d.level, 999999) ASC, d.name ASC, d.id ASC)
                     FROM academic_dormitory_tracks dt
                     JOIN academic_dormitories d ON d.id = dt.dormitory_id
                     WHERE dt.track_id = t.id),
                    '[]'::json
                )
            )
            FROM academic_tracks t
            JOIN identity_users u ON u.id = $1
            WHERE NOT EXISTS (
                SELECT 1 FROM academic_dormitory_tracks dt
                WHERE dt.dormitory_id = $2 AND dt.track_id = t.id
            )
            AND (
                EXISTS (SELECT 1 FROM academic_dormitory_tracks WHERE track_id = t.id)
                OR EXISTS (SELECT 1 FROM academic_classes WHERE track_id = t.id)
                OR (u.all_dormitories AND (SELECT count(*) FROM access_user_groups g WHERE g.user_id = u.id) = 2)
            )
            AND NOT EXISTS (
                (SELECT dormitory_id FROM academic_dormitory_tracks WHERE track_id = t.id
                 UNION
                 SELECT dormitory_id FROM academic_classes WHERE track_id = t.id)
                EXCEPT
                (SELECT dormitory_id FROM access_manageable_dormitories(u.id))
            )
            ORDER BY COALESCE(t.level, 999999) ASC, t.name ASC, t.id ASC"#,
        )
        .bind(actor)
        .bind(dormitory)
        .fetch_all(&mut *tx)
        .await
        .map_err(|_| ())?;
        sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'track.available_list','success',$4)")
            .bind(Uuid::new_v4())
            .bind(actor)
            .bind(request)
            .bind(dormitory)
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(Some(tracks))
    }
    async fn transfer_students(
        &self,
        c: super::application::TransferStudents<'_>,
    ) -> Result<super::application::TransferOutcome, ()> {
        use super::application::TransferOutcome;
        use sqlx::Row;
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query(
            "SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE",
        )
        .bind(c.actor)
        .bind(c.session_hash)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|_| ())?;
        let target=sqlx::query("SELECT cl.id,cl.name,cl.track_id,cl.dormitory_id,d.name AS dorm_name,d.group_scope,t.name AS track_name,cl.teacher_name FROM academic_classes cl JOIN academic_dormitories d ON d.id=cl.dormitory_id JOIN academic_tracks t ON t.id=cl.track_id JOIN identity_users u ON u.id=$1 WHERE cl.id=$4 AND cl.active IS TRUE AND u.enabled AND d.id IN (SELECT dormitory_id FROM access_manageable_dormitories(u.id)) AND EXISTS(SELECT 1 FROM identity_sessions ss WHERE ss.user_id=u.id AND ss.token_hash=$2 AND ss.csrf_hash=$3 AND ss.revoked_at IS NULL AND ss.expires_at>now()) AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='student' AND a.action='edit') FOR SHARE OF cl,d,t").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).bind(c.target_class).fetch_optional(&mut *tx).await.map_err(|_|())?;
        let Some(target) = target else {
            tx.rollback().await.map_err(|_| ())?;
            return Ok(TransferOutcome::NotFound);
        };
        let dorm: Uuid = target.try_get("dormitory_id").map_err(|_| ())?;
        let group: String = target.try_get("group_scope").map_err(|_| ())?;
        let target_track: Uuid = target.try_get("track_id").map_err(|_| ())?;
        let class_name: String = target.try_get("name").map_err(|_| ())?;
        let dorm_name: String = target.try_get("dorm_name").map_err(|_| ())?;
        let track_name: String = target.try_get("track_name").map_err(|_| ())?;
        let teacher_name: Option<String> = target.try_get("teacher_name").map_err(|_| ())?;
        let rows=sqlx::query("SELECT s.id,s.class_id,s.dormitory_id,cl.track_id AS current_track FROM academic_students s JOIN academic_classes cl ON cl.id=s.class_id WHERE s.id=ANY($1) AND s.status='ACTIVE' AND s.group_scope=$2 AND s.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($3)) AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id=s.id) ORDER BY s.id FOR UPDATE OF s").bind(c.students).bind(&group).bind(c.actor).fetch_all(&mut *tx).await.map_err(|_|())?;
        if rows.len() != c.students.len() {
            tx.rollback().await.map_err(|_| ())?;
            return Ok(TransferOutcome::NotFound);
        }
        for row in &rows {
            let student: Uuid = row.try_get("id").map_err(|_| ())?;
            let current_class: Option<Uuid> = row.try_get("class_id").map_err(|_| ())?;
            let current_dorm: Option<Uuid> = row.try_get("dormitory_id").map_err(|_| ())?;
            let current_track: Uuid = row.try_get("current_track").map_err(|_| ())?;
            if current_class.is_none()
                || current_dorm.is_none()
                || current_class == Some(c.target_class)
                || (c.promotion && (current_dorm != Some(dorm) || current_track == target_track))
                || (!c.promotion && current_dorm == Some(dorm) && current_track != target_track)
            {
                tx.rollback().await.map_err(|_| ())?;
                return Ok(TransferOutcome::Conflict);
            }
            let bad:bool=sqlx::query_scalar("SELECT (SELECT count(*) FROM academic_student_class_history WHERE student_id=$1 AND status='STUDYING' AND end_at IS NULL AND class_id=$3)=0 OR (SELECT count(*) FROM academic_student_class_history WHERE student_id=$1 AND status='STUDYING')<>1 OR (SELECT count(*) FROM academic_student_dormitory_history WHERE student_id=$1 AND status='ACTIVE' AND end_at IS NULL AND dormitory_id=$4)<>1 OR (SELECT count(*) FROM academic_student_dormitory_history WHERE student_id=$1 AND status='ACTIVE')<>1 OR EXISTS(SELECT 1 FROM academic_student_class_history WHERE student_id=$1 AND (start_at::date>$2::text::date OR end_at::date>$2::text::date)) OR EXISTS(SELECT 1 FROM academic_student_dormitory_history WHERE student_id=$1 AND (start_at::date>$2::text::date OR end_at::date>$2::text::date))").bind(student).bind(c.date).bind(current_class).bind(current_dorm).fetch_one(&mut *tx).await.map_err(|_|())?;
            if bad {
                tx.rollback().await.map_err(|_| ())?;
                return Ok(TransferOutcome::Conflict);
            }
        }
        for row in rows {
            let student: Uuid = row.try_get("id").map_err(|_| ())?;
            let current_dorm: Option<Uuid> = row.try_get("dormitory_id").map_err(|_| ())?;
            sqlx::query("UPDATE academic_student_class_history SET status=$3,end_at=$2::text::date::timestamp,end_time_basis='ASIA_JAKARTA' WHERE student_id=$1 AND status='STUDYING'").bind(student).bind(c.date).bind(if c.promotion || current_dorm != Some(dorm) {"GRADUATED"} else {"TRANSFERRED"}).execute(&mut *tx).await.map_err(|_|())?;
            if current_dorm != Some(dorm) {
                sqlx::query("UPDATE academic_student_dormitory_history SET status='TRANSFERRED',end_at=$2::text::date::timestamp,end_time_basis='ASIA_JAKARTA' WHERE student_id=$1 AND status='ACTIVE'").bind(student).bind(c.date).execute(&mut *tx).await.map_err(|_|())?;
                sqlx::query("INSERT INTO academic_student_dormitory_history(id,student_id,dormitory_id,start_at,status,dormitory_name_snapshot,time_basis) VALUES($1,$2,$3,$4::text::date::timestamp,'ACTIVE',$5,'ASIA_JAKARTA')").bind(Uuid::new_v4()).bind(student).bind(dorm).bind(c.date).bind(&dorm_name).execute(&mut *tx).await.map_err(|_|())?;
            }
            sqlx::query("INSERT INTO academic_student_class_history(id,student_id,class_id,start_at,status,class_name_snapshot,teacher_name_snapshot,dormitory_name_snapshot,track_name_snapshot,time_basis) VALUES($1,$2,$3,$4::text::date::timestamp,'STUDYING',$5,$6,$7,$8,'ASIA_JAKARTA')").bind(Uuid::new_v4()).bind(student).bind(c.target_class).bind(c.date).bind(&class_name).bind(&teacher_name).bind(&dorm_name).bind(&track_name).execute(&mut *tx).await.map_err(|_|())?;
            sqlx::query("UPDATE academic_students SET class_id=$2,dormitory_id=$3 WHERE id=$1")
                .bind(student)
                .bind(c.target_class)
                .bind(dorm)
                .execute(&mut *tx)
                .await
                .map_err(|_| ())?;
            sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,$5,'success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(student).bind(if c.promotion {"enrollment.promote"} else {"enrollment.transfer"}).execute(&mut *tx).await.map_err(|_|())?;
        }
        tx.commit().await.map_err(|_| ())?;
        Ok(TransferOutcome::Updated)
    }
    async fn update_dormitory(
        &self,
        c: super::application::UpdateDormitory<'_>,
    ) -> Result<DormitoryMutationOutcome, ()> {
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query(
            "SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE",
        )
        .bind(c.actor)
        .bind(c.session_hash)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|_| ())?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u JOIN academic_dormitories d ON d.id=$4 WHERE u.id=$1 AND u.enabled AND d.id IN (SELECT dormitory_id FROM access_manageable_dormitories(u.id)) AND EXISTS(SELECT 1 FROM identity_sessions s WHERE s.user_id=u.id AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>now()) AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory' AND a.action='edit'))").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).bind(c.id).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !allowed {
            sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'dormitory.update','denied',NULL)")
                .bind(Uuid::new_v4())
                .bind(c.actor)
                .bind(c.request)
                .execute(&mut *tx)
                .await
                .map_err(|_| ())?;
            tx.commit().await.map_err(|_| ())?;
            return Ok(DormitoryMutationOutcome::Forbidden);
        }
        let trimmed_name = c.name.trim();
        let duplicate: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM academic_dormitories d JOIN academic_dormitories cur ON cur.id=$1 WHERE d.id<>$1 AND d.group_scope=cur.group_scope AND lower(btrim(d.name))=lower(btrim($2)))",
        )
        .bind(c.id)
        .bind(trimmed_name)
        .fetch_one(&mut *tx)
        .await
        .map_err(|_| ())?;
        if duplicate {
            sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'dormitory.update','denied',$4)")
                .bind(Uuid::new_v4())
                .bind(c.actor)
                .bind(c.request)
                .bind(c.id)
                .execute(&mut *tx)
                .await
                .map_err(|_| ())?;
            tx.commit().await.map_err(|_| ())?;
            return Ok(DormitoryMutationOutcome::Conflict);
        }
        sqlx::query("UPDATE academic_dormitories SET name=$2,level=$3 WHERE id=$1")
            .bind(c.id)
            .bind(trimmed_name)
            .bind(c.level)
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'dormitory.update','success',$4)")
            .bind(Uuid::new_v4())
            .bind(c.actor)
            .bind(c.request)
            .bind(c.id)
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(DormitoryMutationOutcome::Updated)
    }
    async fn dormitory_detail(
        &self,
        actor: Uuid,
        request: Uuid,
        id: Uuid,
    ) -> Result<Option<Value>, ()> {
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        let value:Option<Value>=sqlx::query_scalar("SELECT json_build_object('id',d.id,'name',d.name,'groupScope',d.group_scope,'level',d.level) FROM academic_dormitories d JOIN identity_users u ON u.id=$1 WHERE d.id=$2 AND u.enabled AND d.id IN (SELECT dormitory_id FROM access_manageable_dormitories(u.id)) AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory' AND a.action='view')").bind(actor).bind(id).fetch_optional(&mut *tx).await.map_err(|_|())?;
        sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'dormitory.detail',$4,$5)").bind(Uuid::new_v4()).bind(actor).bind(request).bind(if value.is_some(){"success"}else{"denied"}).bind(if value.is_some(){Some(id)}else{None}).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(value)
    }
    async fn create_dormitory(
        &self,
        c: super::application::CreateDormitory<'_>,
    ) -> Result<CreateDormitoryOutcome, ()> {
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query(
            "SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE",
        )
        .bind(c.actor)
        .bind(c.session_hash)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|_| ())?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND u.all_dormitories AND EXISTS(SELECT 1 FROM identity_sessions s WHERE s.user_id=u.id AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>now()) AND EXISTS(SELECT 1 FROM access_user_groups g WHERE g.user_id=u.id AND g.group_scope=$4) AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory' AND a.action='edit'))").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).bind(c.group).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !allowed {
            sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'dormitory.create','denied')").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).execute(&mut *tx).await.map_err(|_|())?;
            tx.commit().await.map_err(|_| ())?;
            return Ok(CreateDormitoryOutcome::Forbidden);
        }
        let trimmed_name = c.name.trim();
        let duplicate: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM academic_dormitories WHERE group_scope=$1 AND lower(btrim(name))=lower(btrim($2)))",
        )
        .bind(c.group)
        .bind(trimmed_name)
        .fetch_one(&mut *tx)
        .await
        .map_err(|_| ())?;
        if duplicate {
            sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'dormitory.create','denied')")
                .bind(Uuid::new_v4())
                .bind(c.actor)
                .bind(c.request)
                .execute(&mut *tx)
                .await
                .map_err(|_| ())?;
            tx.commit().await.map_err(|_| ())?;
            return Ok(CreateDormitoryOutcome::Conflict);
        }
        let id = Uuid::new_v4();
        sqlx::query(
            "INSERT INTO academic_dormitories(id,name,group_scope,level) VALUES($1,$2,$3,$4)",
        )
        .bind(id)
        .bind(trimmed_name)
        .bind(c.group)
        .bind(c.level)
        .execute(&mut *tx)
        .await
        .map_err(|_| ())?;
        sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'dormitory.create','success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(id).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(CreateDormitoryOutcome::Created(id))
    }
    async fn audit_unauthenticated(&self, request: Uuid) -> Result<(), ()> {
        sqlx::query("INSERT INTO academic_structure_audit_events(id,request_id,action,outcome) VALUES($1,$2,'dormitory.list','denied')").bind(Uuid::new_v4()).bind(request).execute(&self.pool).await.map(|_|()).map_err(|_|())
    }
    async fn list_dormitories(
        &self,
        actor: Uuid,
        request: Uuid,
        q: &ValidatedDormitoryQuery,
    ) -> Result<Option<(Vec<Value>, i64)>, ()> {
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory' AND a.action='view'))").bind(actor).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !allowed {
            sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'dormitory.list','denied')").bind(Uuid::new_v4()).bind(actor).bind(request).execute(&mut *tx).await.map_err(|_|())?;
            tx.commit().await.map_err(|_| ())?;
            return Ok(None);
        }
        let total: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM academic_dormitories d WHERE d.id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) AND ($2='' OR position(lower($2) IN lower(d.name))>0) AND ($3::text IS NULL OR d.group_scope=$3)",
        )
        .bind(actor)
        .bind(&q.search)
        .bind(q.group_scope.as_deref())
        .fetch_one(&mut *tx)
        .await
        .map_err(|_| ())?;
        let items: Vec<Value> = sqlx::query_scalar(
            "SELECT json_build_object('id',d.id,'name',d.name,'groupScope',d.group_scope,'level',d.level,'trackCount',(SELECT count(*) FROM academic_dormitory_tracks dt WHERE dt.dormitory_id=d.id),'activeClassCount',(SELECT count(*) FROM academic_classes c WHERE c.dormitory_id=d.id AND c.active IS TRUE),'activeStudentCount',(SELECT count(*) FROM academic_students s WHERE s.dormitory_id=d.id AND s.status='ACTIVE' AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id=s.id))) FROM academic_dormitories d WHERE d.id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) AND ($2='' OR position(lower($2) IN lower(d.name))>0) AND ($3::text IS NULL OR d.group_scope=$3) ORDER BY COALESCE(d.level, 999999) ASC, d.name ASC, d.id ASC LIMIT $4 OFFSET $5",
        )
        .bind(actor)
        .bind(&q.search)
        .bind(q.group_scope.as_deref())
        .bind(q.limit)
        .bind(q.offset)
        .fetch_all(&mut *tx)
        .await
        .map_err(|_| ())?;
        sqlx::query("INSERT INTO academic_structure_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'dormitory.list','success')").bind(Uuid::new_v4()).bind(actor).bind(request).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(Some((items, total)))
    }
}

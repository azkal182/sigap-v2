use super::application::{Repository, ValidatedQuery};
use serde_json::Value;
use sqlx::PgPool;
use uuid::Uuid;

#[derive(Clone)]
pub(crate) struct PgRepository {
    pub pool: PgPool,
}
impl PgRepository {
    async fn denied_schedule(&self, actor: Uuid, request: Uuid, action: &str) -> Result<(), ()> {
        sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,$4,'denied')").bind(Uuid::new_v4()).bind(actor).bind(request).bind(action).execute(&self.pool).await.map_err(|_|())?;
        Ok(())
    }
}
impl Repository for PgRepository {
    async fn schedule_reconciliation(
        &self,
        actor: Option<Uuid>,
        request: Uuid,
        q: &ValidatedQuery,
    ) -> Result<Option<(Vec<Value>, i64)>, ()> {
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND u.all_dormitories AND (SELECT count(*) FROM access_user_groups g WHERE g.user_id=u.id)=2 AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory.schedule' AND a.action='view'))").bind(actor).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !allowed {
            sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'schedule.reconciliation','denied')").bind(Uuid::new_v4()).bind(actor).bind(request).execute(&mut *tx).await.map_err(|_|())?;
            tx.commit().await.map_err(|_| ())?;
            return Ok(None);
        }
        let source = " WITH issues AS (SELECT s.id,s.active,s.time_basis,s.valid_from,s.valid_to,c.name AS class_name,d.name AS dormitory_name,subject.name AS subject_name,teacher.name AS teacher_name,(s.valid_to IS NOT NULL AND s.valid_to<s.valid_from) AS invalid_interval,COALESCE((SELECT array_agg(other.id ORDER BY other.id) FROM academic_schedule_versions other JOIN academic_schedule_slots os ON os.id=other.slot_id WHERE s.active AND other.active AND other.id<>s.id AND other.day_of_week=s.day_of_week AND (other.class_id=s.class_id OR other.teacher_id=s.teacher_id) AND os.start_time<slot.end_time AND slot.start_time<os.end_time),ARRAY[]::uuid[]) AS overlap_ids FROM academic_schedule_versions s JOIN academic_classes c ON c.id=s.class_id JOIN academic_dormitories d ON d.id=c.dormitory_id JOIN academic_subjects subject ON subject.id=s.subject_id JOIN academic_teachers teacher ON teacher.id=s.teacher_id JOIN academic_schedule_slots slot ON slot.id=s.slot_id WHERE ($1='' OR position(lower($1) IN lower(c.name))>0 OR position(lower($1) IN lower(subject.name))>0 OR position(lower($1) IN lower(teacher.name))>0))";
        let total: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "{source} SELECT count(*) FROM issues WHERE active AND (invalid_interval OR cardinality(overlap_ids)>0)"
        )))
        .bind(&q.search)
        .fetch_one(&mut *tx)
        .await
        .map_err(|_| ())?;
        let items:Vec<Value>=sqlx::query_scalar(sqlx::AssertSqlSafe(format!(r#"{source} SELECT json_build_object('id',id,'active',active,'className',class_name,'dormitoryName',dormitory_name,'subjectName',subject_name,'teacherName',teacher_name,'invalidInterval',invalid_interval,'overlappingScheduleIds',overlap_ids,'timeBasis',time_basis,'validFrom',to_char(valid_from,'YYYY-MM-DD"T"HH24:MI:SS.US') || CASE WHEN time_basis='LEGACY_UTC' THEN 'Z' ELSE '' END,'validTo',CASE WHEN valid_to IS NULL THEN NULL ELSE to_char(valid_to,'YYYY-MM-DD"T"HH24:MI:SS.US') || CASE WHEN time_basis='LEGACY_UTC' THEN 'Z' ELSE '' END END) FROM issues WHERE active AND (invalid_interval OR cardinality(overlap_ids)>0) ORDER BY dormitory_name,class_name,id LIMIT $2 OFFSET $3"#))).bind(&q.search).bind(q.limit).bind(q.offset).fetch_all(&mut *tx).await.map_err(|_|())?;
        sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'schedule.reconciliation','success')").bind(Uuid::new_v4()).bind(actor).bind(request).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(Some((items, total)))
    }
    async fn audit_denied(&self, actor: Uuid, request: Uuid, action: &str) -> Result<(), ()> {
        self.denied_schedule(actor, request, action).await
    }
    async fn get_teacher(
        &self,
        actor: Option<Uuid>,
        request: Uuid,
        teacher: Uuid,
    ) -> Result<super::application::ReadSubstitute, ()> {
        use super::application::ReadSubstitute as R;
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE (a.resource='teacher' OR a.resource='dormitory.teacher') AND a.action='view'))").bind(actor).fetch_one(&mut *tx).await.map_err(|_|())?;
        let item: Option<Value> = if allowed {
            sqlx::query_scalar("SELECT json_build_object('id',t.id,'name',t.name,'active',t.active,'dormitories',COALESCE((SELECT json_agg(json_build_object('id',d.id,'name',d.name,'groupScope',d.group_scope) ORDER BY d.name,d.id) FROM academic_teacher_dormitories td JOIN academic_dormitories d ON d.id=td.dormitory_id WHERE td.teacher_id=t.id AND d.id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))),'[]'::json)) FROM academic_teachers t WHERE t.id=$2 AND (EXISTS(SELECT 1 FROM academic_teacher_dormitories td WHERE td.teacher_id=t.id AND td.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))) OR (NOT EXISTS(SELECT 1 FROM academic_teacher_dormitories td WHERE td.teacher_id=t.id) AND EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.all_dormitories AND (SELECT count(*) FROM access_user_groups g WHERE g.user_id=u.id)=2)))").bind(actor).bind(teacher).fetch_optional(&mut *tx).await.map_err(|_|())?
        } else {
            None
        };
        sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'teacher.detail',$4,$5)").bind(Uuid::new_v4()).bind(actor).bind(request).bind(if item.is_some(){"success"}else{"denied"}).bind(if item.is_some(){Some(teacher)}else{None}).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(if actor.is_none() {
            R::Unauthenticated
        } else if !allowed {
            R::Forbidden
        } else if let Some(v) = item {
            R::Found(Some(v))
        } else {
            R::NotFound
        })
    }
    async fn close_slot(
        &self,
        c: super::application::CloseSlot<'_>,
    ) -> Result<super::application::CreateScheduleResult, ()> {
        use super::application::CreateScheduleResult as R;
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-schedule-write-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions s ON s.user_id=u.id WHERE u.id=$1 AND u.enabled AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory.schedule' AND a.action IN ('edit','update','delete')))").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !allowed {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "slot.close")
                .await?;
            return Ok(R::Forbidden);
        }
        let target:Option<Uuid>=sqlx::query_scalar("SELECT id FROM academic_schedule_slots WHERE id=$2 AND dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) FOR UPDATE").bind(c.actor).bind(c.slot_id).fetch_optional(&mut *tx).await.map_err(|_|())?;
        if target.is_none() {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "slot.close")
                .await?;
            return Ok(R::NotFound);
        }
        let busy: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM academic_schedule_versions WHERE slot_id=$1 AND active)",
        )
        .bind(c.slot_id)
        .fetch_one(&mut *tx)
        .await
        .map_err(|_| ())?;
        if busy {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "slot.close")
                .await?;
            return Ok(R::Stale);
        }
        sqlx::query("UPDATE academic_schedule_slots SET retired_at=COALESCE(retired_at,clock_timestamp()) WHERE id=$1").bind(c.slot_id).execute(&mut *tx).await.map_err(|_|())?;
        sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'slot.close','success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(c.slot_id).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(R::Created(c.slot_id))
    }
    async fn close_homeroom(
        &self,
        c: super::application::CloseHomeroom<'_>,
    ) -> Result<super::application::CreateScheduleResult, ()> {
        use super::application::CreateScheduleResult as R;
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-homeroom-write-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions s ON s.user_id=u.id WHERE u.id=$1 AND u.enabled AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory' AND a.action='edit'))").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !allowed {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "homeroom.close")
                .await?;
            return Ok(R::Forbidden);
        }
        let target:Option<Uuid>=sqlx::query_scalar("SELECT cl.id FROM academic_classes cl WHERE cl.id=$2 AND cl.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) FOR SHARE OF cl").bind(c.actor).bind(c.class_id).fetch_optional(&mut *tx).await.map_err(|_|())?;
        if target.is_none() {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "homeroom.close")
                .await?;
            return Ok(R::NotFound);
        }
        sqlx::query("UPDATE academic_class_homeroom_assignments SET valid_to=clock_timestamp() WHERE class_id=$1 AND valid_to IS NULL").bind(c.class_id).execute(&mut *tx).await.map_err(|_|())?;
        sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'homeroom.close','success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(c.class_id).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(R::Created(c.class_id))
    }
    async fn set_teacher_dormitories(
        &self,
        c: super::application::SetTeacherDormitories<'_>,
    ) -> Result<super::application::CreateScheduleResult, ()> {
        use super::application::CreateScheduleResult as R;
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-teacher-write-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-schedule-write-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-homeroom-write-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions s ON s.user_id=u.id WHERE u.id=$1 AND u.enabled AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE (a.resource='teacher' OR a.resource='dormitory.teacher') AND a.action IN ('edit','update')))").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !allowed {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "teacher.dormitories")
                .await?;
            return Ok(R::Forbidden);
        }
        let target:Option<Uuid>=sqlx::query_scalar("SELECT t.id FROM academic_teachers t WHERE t.id=$2 AND NOT EXISTS(SELECT 1 FROM academic_teacher_dormitories td WHERE td.teacher_id=t.id AND td.dormitory_id NOT IN (SELECT dormitory_id FROM access_manageable_dormitories($1))) AND ((cardinality($3::uuid[])>0 AND EXISTS(SELECT 1 FROM academic_teacher_dormitories td WHERE td.teacher_id=t.id)) OR EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.all_dormitories AND (SELECT count(*) FROM access_user_groups g WHERE g.user_id=u.id)=2)) AND (SELECT count(*) FROM academic_dormitories d WHERE d.id=ANY($3) AND d.id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)))=cardinality($3::uuid[]) FOR UPDATE OF t").bind(c.actor).bind(c.teacher_id).bind(&c.input.dormitory_ids).fetch_optional(&mut *tx).await.map_err(|_|())?;
        if target.is_none() {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "teacher.dormitories")
                .await?;
            return Ok(R::NotFound);
        }
        let busy:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM academic_schedule_versions s JOIN academic_classes cl ON cl.id=s.class_id WHERE s.teacher_id=$1 AND s.active AND cl.dormitory_id<>ALL($2)) OR EXISTS(SELECT 1 FROM academic_class_homeroom_assignments h JOIN academic_classes cl ON cl.id=h.class_id WHERE h.teacher_id=$1 AND h.valid_to IS NULL AND cl.dormitory_id<>ALL($2))").bind(c.teacher_id).bind(&c.input.dormitory_ids).fetch_one(&mut *tx).await.map_err(|_|())?;
        if busy {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "teacher.dormitories")
                .await?;
            return Ok(R::Stale);
        }
        sqlx::query("WITH removed AS (DELETE FROM academic_teacher_dormitories WHERE teacher_id=$1 AND dormitory_id<>ALL($2) RETURNING dormitory_id) INSERT INTO academic_teacher_dormitory_changes(id,teacher_id,dormitory_id,action,actor_id) SELECT gen_random_uuid(),$1,dormitory_id,'removed',$3 FROM removed").bind(c.teacher_id).bind(&c.input.dormitory_ids).bind(c.actor).execute(&mut *tx).await.map_err(|_|())?;
        sqlx::query("WITH added AS (INSERT INTO academic_teacher_dormitories(teacher_id,dormitory_id) SELECT $1,unnest($2::uuid[]) ON CONFLICT DO NOTHING RETURNING dormitory_id) INSERT INTO academic_teacher_dormitory_changes(id,teacher_id,dormitory_id,action,actor_id) SELECT gen_random_uuid(),$1,dormitory_id,'added',$3 FROM added").bind(c.teacher_id).bind(&c.input.dormitory_ids).bind(c.actor).execute(&mut *tx).await.map_err(|_|())?;
        sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'teacher.dormitories','success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(c.teacher_id).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(R::Created(c.teacher_id))
    }
    async fn set_teacher_status(
        &self,
        c: super::application::SetTeacherStatus<'_>,
    ) -> Result<super::application::CreateScheduleResult, ()> {
        use super::application::CreateScheduleResult as R;
        let action = if c.input.active {
            "teacher.activate"
        } else {
            "teacher.deactivate"
        };
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-teacher-write-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-schedule-write-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-homeroom-write-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions s ON s.user_id=u.id WHERE u.id=$1 AND u.enabled AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE (a.resource='teacher' OR a.resource='dormitory.teacher') AND a.action IN ('edit','update')))").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !allowed {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, action).await?;
            return Ok(R::Forbidden);
        }
        let target:Option<Uuid>=sqlx::query_scalar("SELECT t.id FROM academic_teachers t WHERE t.id=$2 AND NOT EXISTS(SELECT 1 FROM academic_teacher_dormitories td WHERE td.teacher_id=t.id AND td.dormitory_id NOT IN (SELECT dormitory_id FROM access_manageable_dormitories($1))) AND (EXISTS(SELECT 1 FROM academic_teacher_dormitories td WHERE td.teacher_id=t.id) OR EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.all_dormitories AND (SELECT count(*) FROM access_user_groups g WHERE g.user_id=u.id)=2)) FOR UPDATE OF t").bind(c.actor).bind(c.teacher_id).fetch_optional(&mut *tx).await.map_err(|_|())?;
        if target.is_none() {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, action).await?;
            return Ok(R::NotFound);
        }
        if !c.input.active {
            let busy:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM academic_schedule_versions WHERE teacher_id=$1 AND active) OR EXISTS(SELECT 1 FROM academic_class_homeroom_assignments WHERE teacher_id=$1 AND valid_to IS NULL)").bind(c.teacher_id).fetch_one(&mut *tx).await.map_err(|_|())?;
            if busy {
                tx.rollback().await.map_err(|_| ())?;
                self.denied_schedule(c.actor, c.request, action).await?;
                return Ok(R::Stale);
            }
        }
        sqlx::query("UPDATE academic_teachers SET active=$2 WHERE id=$1")
            .bind(c.teacher_id)
            .bind(c.input.active)
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,$4,'success',$5)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(action).bind(c.teacher_id).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(R::Created(c.teacher_id))
    }
    async fn update_teacher(
        &self,
        c: super::application::UpdateTeacher<'_>,
    ) -> Result<super::application::CreateScheduleResult, ()> {
        use super::application::CreateScheduleResult as R;
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-teacher-write-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions s ON s.user_id=u.id WHERE u.id=$1 AND u.enabled AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE (a.resource='teacher' OR a.resource='dormitory.teacher') AND a.action IN ('edit','update')))").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !allowed {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "teacher.update")
                .await?;
            return Ok(R::Forbidden);
        }
        let old_name:Option<String>=sqlx::query_scalar("SELECT t.name FROM academic_teachers t WHERE t.id=$2 AND NOT EXISTS(SELECT 1 FROM academic_teacher_dormitories td WHERE td.teacher_id=t.id AND td.dormitory_id NOT IN (SELECT dormitory_id FROM access_manageable_dormitories($1))) AND (EXISTS(SELECT 1 FROM academic_teacher_dormitories td WHERE td.teacher_id=t.id) OR EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.all_dormitories AND (SELECT count(*) FROM access_user_groups g WHERE g.user_id=u.id)=2)) FOR UPDATE OF t").bind(c.actor).bind(c.teacher_id).fetch_optional(&mut *tx).await.map_err(|_|())?;
        let Some(old_name) = old_name else {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "teacher.update")
                .await?;
            return Ok(R::NotFound);
        };
        if old_name != c.input.name.trim() {
            sqlx::query("INSERT INTO academic_teacher_name_changes(id,teacher_id,previous_name,new_name,actor_id) VALUES($1,$2,$3,$4,$5)").bind(Uuid::new_v4()).bind(c.teacher_id).bind(&old_name).bind(c.input.name.trim()).bind(c.actor).execute(&mut *tx).await.map_err(|_|())?;
            sqlx::query("UPDATE academic_teachers SET name=$2 WHERE id=$1")
                .bind(c.teacher_id)
                .bind(c.input.name.trim())
                .execute(&mut *tx)
                .await
                .map_err(|_| ())?;
        }
        sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'teacher.update','success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(c.teacher_id).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(R::Created(c.teacher_id))
    }
    async fn close_schedule(
        &self,
        c: super::application::CloseSchedule<'_>,
    ) -> Result<super::application::CreateScheduleResult, ()> {
        use super::application::CreateScheduleResult as R;
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-schedule-write-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions s ON s.user_id=u.id WHERE u.id=$1 AND u.enabled AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory.schedule' AND a.action IN ('edit','update','delete')))").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !allowed {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "schedule.close")
                .await?;
            return Ok(R::Forbidden);
        }
        let target:Option<Uuid>=sqlx::query_scalar("SELECT s.id FROM academic_schedule_versions s JOIN academic_classes cl ON cl.id=s.class_id WHERE s.id=$2 AND cl.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) FOR UPDATE OF s").bind(c.actor).bind(c.schedule_id).fetch_optional(&mut *tx).await.map_err(|_|())?;
        if target.is_none() {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "schedule.close")
                .await?;
            return Ok(R::NotFound);
        }
        sqlx::query("UPDATE academic_schedule_versions SET active=false,ended_at=COALESCE(ended_at,clock_timestamp()) WHERE id=$1 AND active").bind(c.schedule_id).execute(&mut *tx).await.map_err(|_|())?;
        sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'schedule.close','success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(c.schedule_id).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(R::Created(c.schedule_id))
    }
    async fn update_slot(
        &self,
        c: super::application::UpdateSlot<'_>,
    ) -> Result<super::application::CreateScheduleResult, ()> {
        use super::application::CreateScheduleResult as R;
        use sqlx::Row;
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-schedule-write-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions s ON s.user_id=u.id WHERE u.id=$1 AND u.enabled AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory.schedule' AND a.action IN ('edit','update')))").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !allowed {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "slot.update")
                .await?;
            return Ok(R::Forbidden);
        }
        let slot=sqlx::query("SELECT id,dormitory_id,slot_number,to_char(start_time,'HH24:MI') AS start_time,to_char(end_time,'HH24:MI') AS end_time FROM academic_schedule_slots WHERE id=$2 AND retired_at IS NULL AND dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) FOR UPDATE").bind(c.actor).bind(c.slot_id).fetch_optional(&mut *tx).await.map_err(|_|())?;
        let Some(slot) = slot else {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "slot.update")
                .await?;
            return Ok(R::NotFound);
        };
        let same_time = slot.try_get::<String, _>("start_time").map_err(|_| ())?
            == c.input.start_time
            && slot.try_get::<String, _>("end_time").map_err(|_| ())? == c.input.end_time;
        if same_time {
            if c.input
                .confirmed_conflict_ids
                .as_ref()
                .is_some_and(|v| !v.is_empty())
            {
                tx.rollback().await.map_err(|_| ())?;
                self.denied_schedule(c.actor, c.request, "slot.update")
                    .await?;
                return Ok(R::Stale);
            }
            sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'slot.update','success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(c.slot_id).execute(&mut *tx).await.map_err(|_|())?;
            tx.commit().await.map_err(|_| ())?;
            return Ok(R::Created(c.slot_id));
        }
        let internal_conflicts:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM academic_schedule_versions a JOIN academic_schedule_versions b ON b.slot_id=a.slot_id AND b.id>a.id AND b.active AND b.day_of_week=a.day_of_week AND (b.teacher_id=a.teacher_id OR b.class_id=a.class_id) WHERE a.slot_id=$1 AND a.active)").bind(c.slot_id).fetch_one(&mut *tx).await.map_err(|_|())?;
        if internal_conflicts {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "slot.update")
                .await?;
            return Ok(R::Stale);
        }
        let affected:Vec<Uuid>=sqlx::query_scalar("SELECT id FROM academic_schedule_versions WHERE slot_id=$1 AND active ORDER BY id FOR UPDATE").bind(c.slot_id).fetch_all(&mut *tx).await.map_err(|_|())?;
        let conflicts=sqlx::query("SELECT DISTINCT s.id,cl.dormitory_id,cl.name AS class_name,t.name AS teacher_name,subject.name AS subject_name,slot.start_time::text AS start_time,slot.end_time::text AS end_time FROM academic_schedule_versions s JOIN academic_classes cl ON cl.id=s.class_id JOIN academic_teachers t ON t.id=s.teacher_id JOIN academic_subjects subject ON subject.id=s.subject_id JOIN academic_schedule_slots slot ON slot.id=s.slot_id JOIN academic_schedule_versions affected ON affected.slot_id=$1 AND affected.active AND affected.day_of_week=s.day_of_week AND (affected.class_id=s.class_id OR affected.teacher_id=s.teacher_id) WHERE s.active AND s.slot_id<>$1 AND slot.start_time<$3::text::time AND $2::text::time<slot.end_time ORDER BY s.id").bind(c.slot_id).bind(&c.input.start_time).bind(&c.input.end_time).fetch_all(&mut *tx).await.map_err(|_|())?;
        if conflicts.len() > 100 {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "slot.update")
                .await?;
            return Ok(R::Stale);
        }
        let ids: Vec<Uuid> = conflicts
            .iter()
            .map(|r| r.try_get("id"))
            .collect::<Result<_, _>>()
            .map_err(|_| ())?;
        let all_visible:bool=sqlx::query_scalar("SELECT NOT EXISTS(SELECT 1 FROM academic_schedule_versions s JOIN academic_classes cl ON cl.id=s.class_id WHERE s.id=ANY($2) AND cl.dormitory_id NOT IN (SELECT dormitory_id FROM access_manageable_dormitories($1)))").bind(c.actor).bind(&ids).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !all_visible {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "slot.update")
                .await?;
            return Ok(R::Forbidden);
        }
        let decision =
            super::domain::conflict_decision(&ids, c.input.confirmed_conflict_ids.as_deref());
        if decision == super::domain::ConflictDecision::Stale {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "slot.update")
                .await?;
            return Ok(R::Stale);
        }
        if decision == super::domain::ConflictDecision::Preview {
            let rows=conflicts.into_iter().map(|r|->Result<Value,()>{Ok(serde_json::json!({"id":r.try_get::<Uuid,_>("id").map_err(|_|())?,"dormitoryId":r.try_get::<Uuid,_>("dormitory_id").map_err(|_|())?,"className":r.try_get::<String,_>("class_name").map_err(|_|())?,"teacherName":r.try_get::<String,_>("teacher_name").map_err(|_|())?,"subjectName":r.try_get::<String,_>("subject_name").map_err(|_|())?,"startTime":r.try_get::<String,_>("start_time").map_err(|_|())?,"endTime":r.try_get::<String,_>("end_time").map_err(|_|())?}))}).collect::<Result<Vec<_>,_>>()?;
            sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'schedule.conflicts','success')").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).execute(&mut *tx).await.map_err(|_|())?;
            tx.commit().await.map_err(|_| ())?;
            return Ok(R::Conflicts(rows));
        }
        let new_id = Uuid::new_v4();
        let dormitory: Uuid = slot.try_get("dormitory_id").map_err(|_| ())?;
        let slot_number: i32 = slot.try_get("slot_number").map_err(|_| ())?;
        sqlx::query("UPDATE academic_schedule_slots SET retired_at=clock_timestamp() WHERE id=$1")
            .bind(c.slot_id)
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query("INSERT INTO academic_schedule_slots(id,dormitory_id,slot_number,start_time,end_time) VALUES($1,$2,$3,$4::text::time,$5::text::time)").bind(new_id).bind(dormitory).bind(slot_number).bind(&c.input.start_time).bind(&c.input.end_time).execute(&mut *tx).await.map_err(|_|())?;
        let closed_ids: Vec<Uuid> = ids.iter().chain(affected.iter()).copied().collect();
        sqlx::query("WITH closed AS (UPDATE academic_schedule_versions SET active=false,ended_at=clock_timestamp() WHERE id=ANY($1) RETURNING id) INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) SELECT gen_random_uuid(),$2,$3,'schedule.close','success',id FROM closed").bind(&closed_ids).bind(c.actor).bind(c.request).execute(&mut *tx).await.map_err(|_|())?;
        sqlx::query("WITH created AS (INSERT INTO academic_schedule_versions(id,class_id,subject_id,teacher_id,slot_id,day_of_week,active,valid_from,valid_to,time_basis,effective_from,source_schedule_id) SELECT gen_random_uuid(),class_id,subject_id,teacher_id,$2,day_of_week,true,valid_from,valid_to,time_basis,clock_timestamp(),id FROM academic_schedule_versions WHERE id=ANY($1) RETURNING id) INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) SELECT gen_random_uuid(),$3,$4,'schedule.reslot','success',id FROM created").bind(&affected).bind(new_id).bind(c.actor).bind(c.request).execute(&mut *tx).await.map_err(|_|())?;
        sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'slot.update','success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(new_id).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(R::Created(new_id))
    }
    async fn get_homeroom(
        &self,
        actor: Option<Uuid>,
        request: Uuid,
        class_id: Uuid,
    ) -> Result<super::application::ReadSubstitute, ()> {
        use super::application::ReadSubstitute as R;
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory' AND a.action='view'))").bind(actor).fetch_one(&mut *tx).await.map_err(|_|())?;
        let item: Option<Value> = if allowed {
            sqlx::query_scalar("SELECT json_build_object('classId',c.id,'legacyTeacherName',c.teacher_name,'assignment',CASE WHEN h.id IS NULL THEN NULL ELSE json_build_object('id',h.id,'teacherId',t.id,'teacherName',t.name,'validFrom',to_char(h.valid_from AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')) END) FROM academic_classes c LEFT JOIN academic_class_homeroom_assignments h ON h.class_id=c.id AND h.valid_to IS NULL LEFT JOIN academic_teachers t ON t.id=h.teacher_id WHERE c.id=$2 AND c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))").bind(actor).bind(class_id).fetch_optional(&mut *tx).await.map_err(|_|())?
        } else {
            None
        };
        sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'homeroom.read',$4,$5)").bind(Uuid::new_v4()).bind(actor).bind(request).bind(if item.is_some(){"success"}else{"denied"}).bind(if item.is_some(){Some(class_id)}else{None}).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(if actor.is_none() {
            R::Unauthenticated
        } else if !allowed {
            R::Forbidden
        } else if let Some(v) = item {
            R::Found(Some(v))
        } else {
            R::NotFound
        })
    }
    async fn assign_homeroom(
        &self,
        c: super::application::AssignHomeroom<'_>,
    ) -> Result<super::application::CreateScheduleResult, ()> {
        use super::application::CreateScheduleResult as R;
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-homeroom-write-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions s ON s.user_id=u.id WHERE u.id=$1 AND u.enabled AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory' AND a.action='edit'))").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !allowed {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "homeroom.assign")
                .await?;
            return Ok(R::Forbidden);
        }
        let target:Option<Uuid>=sqlx::query_scalar("SELECT cl.id FROM academic_classes cl JOIN academic_teacher_dormitories td ON td.dormitory_id=cl.dormitory_id AND td.teacher_id=$3 JOIN academic_teachers t ON t.id=td.teacher_id AND t.active WHERE cl.id=$2 AND cl.active IS TRUE AND cl.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) FOR SHARE OF cl,td,t").bind(c.actor).bind(c.class_id).bind(c.input.teacher_id).fetch_optional(&mut *tx).await.map_err(|_|())?;
        if target.is_none() {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "homeroom.assign")
                .await?;
            return Ok(R::NotFound);
        }
        let current:Option<(Uuid,Uuid)>=sqlx::query_as("SELECT id,teacher_id FROM academic_class_homeroom_assignments WHERE class_id=$1 AND valid_to IS NULL FOR UPDATE").bind(c.class_id).fetch_optional(&mut *tx).await.map_err(|_|())?;
        if let Some((id, teacher)) = current
            && teacher == c.input.teacher_id
        {
            sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'homeroom.assign','success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(c.class_id).execute(&mut *tx).await.map_err(|_|())?;
            tx.commit().await.map_err(|_| ())?;
            return Ok(R::Created(id));
        }
        let busy:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM academic_class_homeroom_assignments WHERE teacher_id=$1 AND class_id<>$2 AND valid_to IS NULL)").bind(c.input.teacher_id).bind(c.class_id).fetch_one(&mut *tx).await.map_err(|_|())?;
        if busy {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "homeroom.assign")
                .await?;
            return Ok(R::Stale);
        }
        if let Some((id, _)) = current {
            sqlx::query("UPDATE academic_class_homeroom_assignments SET valid_to=clock_timestamp() WHERE id=$1").bind(id).execute(&mut *tx).await.map_err(|_|())?;
        }
        let id = Uuid::new_v4();
        sqlx::query("INSERT INTO academic_class_homeroom_assignments(id,class_id,teacher_id,valid_from) VALUES($1,$2,$3,clock_timestamp())").bind(id).bind(c.class_id).bind(c.input.teacher_id).execute(&mut *tx).await.map_err(|_|())?;
        sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'homeroom.assign','success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(c.class_id).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(R::Created(id))
    }
    async fn create_teacher(
        &self,
        c: super::application::CreateTeacher<'_>,
    ) -> Result<super::application::CreateScheduleResult, ()> {
        use super::application::CreateScheduleResult as R;
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-teacher-write-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions s ON s.user_id=u.id WHERE u.id=$1 AND u.enabled AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE (a.resource='teacher' AND a.action IN ('add','create')) OR (a.resource='dormitory.teacher' AND a.action='create')))").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !allowed {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "teacher.create")
                .await?;
            return Ok(R::Forbidden);
        }
        let target_allowed:bool=sqlx::query_scalar("SELECT access_is_user_within_authority($1,$2) AND (SELECT count(*) FROM academic_dormitories d WHERE d.id=ANY($3) AND d.id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)))=cardinality($3::uuid[])").bind(c.actor).bind(c.input.user_id).bind(&c.input.dormitory_ids).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !target_allowed {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "teacher.create")
                .await?;
            return Ok(R::NotFound);
        }
        let id = Uuid::new_v4();
        let inserted:Option<Uuid>=sqlx::query_scalar("INSERT INTO academic_teachers(id,user_id,name,active) VALUES($1,$2,$3,true) ON CONFLICT(user_id) DO NOTHING RETURNING id").bind(id).bind(c.input.user_id).bind(c.input.name.trim()).fetch_optional(&mut *tx).await.map_err(|_|())?;
        if inserted.is_none() {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "teacher.create")
                .await?;
            return Ok(R::Stale);
        }
        sqlx::query("INSERT INTO academic_teacher_dormitories(teacher_id,dormitory_id) SELECT $1,unnest($2::uuid[])").bind(id).bind(&c.input.dormitory_ids).execute(&mut *tx).await.map_err(|_|())?;
        sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'teacher.create','success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(id).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(R::Created(id))
    }
    async fn get_substitute(
        &self,
        actor: Option<Uuid>,
        request: Uuid,
        teacher: Uuid,
    ) -> Result<super::application::ReadSubstitute, ()> {
        use super::application::ReadSubstitute as R;
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE (a.resource='teacher' OR a.resource='dormitory.teacher') AND a.action='view'))").bind(actor).fetch_one(&mut *tx).await.map_err(|_|())?;
        let visible: bool = if allowed {
            sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM academic_teachers t WHERE t.id=$2 AND NOT EXISTS(SELECT 1 FROM academic_teacher_dormitories td WHERE td.teacher_id=t.id AND td.dormitory_id NOT IN (SELECT dormitory_id FROM access_manageable_dormitories($1))) AND (EXISTS(SELECT 1 FROM academic_teacher_dormitories td WHERE td.teacher_id=t.id) OR EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.all_dormitories AND (SELECT count(*) FROM access_user_groups g WHERE g.user_id=u.id)=2)))").bind(actor).bind(teacher).fetch_one(&mut *tx).await.map_err(|_|())?
        } else {
            false
        };
        let pair: Option<Value> = if visible {
            sqlx::query_scalar("SELECT json_build_object('id',p.id,'primaryTeacherId',p.primary_teacher_id,'substituteTeacherId',s.id,'substituteTeacherName',s.name,'validFrom',to_char(p.valid_from AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')) FROM academic_teacher_substitute_pairs p JOIN academic_teachers s ON s.id=p.substitute_teacher_id WHERE p.primary_teacher_id=$2 AND p.valid_to IS NULL AND NOT EXISTS(SELECT 1 FROM academic_teacher_dormitories td WHERE td.teacher_id=s.id AND td.dormitory_id NOT IN (SELECT dormitory_id FROM access_manageable_dormitories($1))) AND (EXISTS(SELECT 1 FROM academic_teacher_dormitories td WHERE td.teacher_id=s.id) OR EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.all_dormitories AND (SELECT count(*) FROM access_user_groups g WHERE g.user_id=u.id)=2))").bind(actor).bind(teacher).fetch_optional(&mut *tx).await.map_err(|_|())?
        } else {
            None
        };
        let pair_hidden: bool = if visible && pair.is_none() {
            sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM academic_teacher_substitute_pairs WHERE primary_teacher_id=$1 AND valid_to IS NULL)").bind(teacher).fetch_one(&mut *tx).await.map_err(|_|())?
        } else {
            false
        };
        let outcome = if visible && !pair_hidden {
            "success"
        } else {
            "denied"
        };
        sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'teacher.substitute.read',$4,$5)").bind(Uuid::new_v4()).bind(actor).bind(request).bind(outcome).bind(if visible {Some(teacher)}else{None}).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(if actor.is_none() {
            R::Unauthenticated
        } else if !allowed {
            R::Forbidden
        } else if !visible || pair_hidden {
            R::NotFound
        } else {
            R::Found(pair)
        })
    }
    async fn assign_substitute(
        &self,
        c: super::application::AssignSubstitute<'_>,
    ) -> Result<super::application::CreateScheduleResult, ()> {
        use super::application::CreateScheduleResult as R;
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-teacher-pairs-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions s ON s.user_id=u.id WHERE u.id=$1 AND u.enabled AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE (a.resource='teacher' OR a.resource='dormitory.teacher') AND a.action IN ('edit','update')))").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !allowed {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "teacher.substitute")
                .await?;
            return Ok(R::Forbidden);
        }
        let ids = [c.teacher_id, c.input.substitute_teacher_id];
        let allowed_targets:bool=sqlx::query_scalar("SELECT (SELECT count(*) FROM academic_teachers WHERE id=ANY($2) AND active)=2 AND NOT EXISTS(SELECT 1 FROM academic_teacher_dormitories td WHERE td.teacher_id=ANY($2) AND td.dormitory_id NOT IN (SELECT dormitory_id FROM access_manageable_dormitories($1))) AND (NOT EXISTS(SELECT 1 FROM academic_teachers t WHERE t.id=ANY($2) AND NOT EXISTS(SELECT 1 FROM academic_teacher_dormitories td WHERE td.teacher_id=t.id)) OR EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.all_dormitories AND (SELECT count(*) FROM access_user_groups g WHERE g.user_id=u.id)=2))").bind(c.actor).bind(&ids[..]).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !allowed_targets {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "teacher.substitute")
                .await?;
            return Ok(R::NotFound);
        }
        let existing:Option<(Uuid,Uuid)>=sqlx::query_as("SELECT id,substitute_teacher_id FROM academic_teacher_substitute_pairs WHERE primary_teacher_id=$1 AND valid_to IS NULL FOR UPDATE").bind(c.teacher_id).fetch_optional(&mut *tx).await.map_err(|_|())?;
        if let Some((pair, old_substitute)) = existing {
            let old_visible:bool=sqlx::query_scalar("SELECT NOT EXISTS(SELECT 1 FROM academic_teacher_dormitories td WHERE td.teacher_id=$2 AND td.dormitory_id NOT IN (SELECT dormitory_id FROM access_manageable_dormitories($1))) AND (EXISTS(SELECT 1 FROM academic_teacher_dormitories td WHERE td.teacher_id=$2) OR EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.all_dormitories AND (SELECT count(*) FROM access_user_groups g WHERE g.user_id=u.id)=2))").bind(c.actor).bind(old_substitute).fetch_one(&mut *tx).await.map_err(|_|())?;
            if !old_visible {
                tx.rollback().await.map_err(|_| ())?;
                self.denied_schedule(c.actor, c.request, "teacher.substitute")
                    .await?;
                return Ok(R::Forbidden);
            }
            if old_substitute == c.input.substitute_teacher_id {
                sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'teacher.substitute','success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(c.teacher_id).execute(&mut *tx).await.map_err(|_|())?;
                tx.commit().await.map_err(|_| ())?;
                return Ok(R::Created(pair));
            }
        }
        let already_used:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM academic_teacher_substitute_pairs WHERE substitute_teacher_id=$1 AND valid_to IS NULL AND primary_teacher_id<>$2)").bind(c.input.substitute_teacher_id).bind(c.teacher_id).fetch_one(&mut *tx).await.map_err(|_|())?;
        if already_used {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "teacher.substitute")
                .await?;
            return Ok(R::Stale);
        }
        if let Some((pair, _)) = existing {
            sqlx::query("UPDATE academic_teacher_substitute_pairs SET valid_to=clock_timestamp() WHERE id=$1").bind(pair).execute(&mut *tx).await.map_err(|_|())?;
        }
        let pair = Uuid::new_v4();
        sqlx::query("INSERT INTO academic_teacher_substitute_pairs(id,primary_teacher_id,substitute_teacher_id,valid_from) VALUES($1,$2,$3,clock_timestamp())").bind(pair).bind(c.teacher_id).bind(c.input.substitute_teacher_id).execute(&mut *tx).await.map_err(|_|())?;
        sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'teacher.substitute','success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(c.teacher_id).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(R::Created(pair))
    }
    async fn list_slots(
        &self,
        actor: Option<Uuid>,
        request: Uuid,
        q: &ValidatedQuery,
    ) -> Result<Option<(Vec<Value>, i64)>, ()> {
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory.schedule' AND a.action='view'))").bind(actor).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !allowed {
            sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'slot.list','denied')").bind(Uuid::new_v4()).bind(actor).bind(request).execute(&mut *tx).await.map_err(|_|())?;
            tx.commit().await.map_err(|_| ())?;
            return Ok(None);
        }
        let filter = " FROM academic_schedule_slots s JOIN academic_dormitories d ON d.id=s.dormitory_id WHERE s.retired_at IS NULL AND d.id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) AND ($2='' OR position(lower($2) IN lower(d.name))>0)";
        let total: i64 =
            sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT count(*){filter}")))
                .bind(actor)
                .bind(&q.search)
                .fetch_one(&mut *tx)
                .await
                .map_err(|_| ())?;
        let items:Vec<Value>=sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT json_build_object('id',s.id,'dormitoryId',d.id,'dormitoryName',d.name,'groupScope',d.group_scope,'slotNumber',s.slot_number,'startTime',to_char(s.start_time,'HH24:MI'),'endTime',to_char(s.end_time,'HH24:MI')){filter} ORDER BY d.name,s.slot_number,s.id LIMIT $3 OFFSET $4"))).bind(actor).bind(&q.search).bind(q.limit).bind(q.offset).fetch_all(&mut *tx).await.map_err(|_|())?;
        sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'slot.list','success')").bind(Uuid::new_v4()).bind(actor).bind(request).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(Some((items, total)))
    }
    async fn create_slot(
        &self,
        c: super::application::CreateSlot<'_>,
    ) -> Result<super::application::CreateScheduleResult, ()> {
        use super::application::CreateScheduleResult as R;
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-schedule-write-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions s ON s.user_id=u.id WHERE u.id=$1 AND u.enabled AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory.schedule' AND a.action='create'))").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !allowed {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "slot.create")
                .await?;
            return Ok(R::Forbidden);
        }
        let dorm:Option<Uuid>=sqlx::query_scalar("SELECT id FROM academic_dormitories WHERE id=$2 AND id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) FOR SHARE").bind(c.actor).bind(c.input.dormitory_id).fetch_optional(&mut *tx).await.map_err(|_|())?;
        if dorm.is_none() {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "slot.create")
                .await?;
            return Ok(R::NotFound);
        }
        let id = Uuid::new_v4();
        let inserted:Option<Uuid>=sqlx::query_scalar("INSERT INTO academic_schedule_slots(id,dormitory_id,slot_number,start_time,end_time) VALUES($1,$2,$3,$4::text::time,$5::text::time) ON CONFLICT(dormitory_id,slot_number) WHERE retired_at IS NULL DO NOTHING RETURNING id").bind(id).bind(c.input.dormitory_id).bind(c.input.slot_number).bind(&c.input.start_time).bind(&c.input.end_time).fetch_optional(&mut *tx).await.map_err(|_|())?;
        if inserted.is_none() {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "slot.create")
                .await?;
            return Ok(R::Stale);
        }
        sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'slot.create','success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(id).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(R::Created(id))
    }
    async fn create_schedule(
        &self,
        c: super::application::CreateSchedule<'_>,
    ) -> Result<super::application::CreateScheduleResult, ()> {
        use super::application::CreateScheduleResult as R;
        use sqlx::Row;
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-schedule-write-v1',0))")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        let authorized:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions s ON s.user_id=u.id WHERE u.id=$1 AND u.enabled AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory.schedule' AND (($4::boolean AND a.action IN ('edit','update')) OR (NOT $4::boolean AND a.action='create'))))").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).bind(c.input.replaces_schedule_id.is_some()).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !authorized {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "schedule.create")
                .await?;
            return Ok(R::Forbidden);
        }
        let i = c.input;
        let valid:Option<Uuid>=sqlx::query_scalar("SELECT c.id FROM academic_classes c JOIN academic_schedule_slots slot ON slot.id=$3 AND slot.dormitory_id=c.dormitory_id AND slot.retired_at IS NULL JOIN academic_subjects subject ON subject.id=$4 AND subject.track_id=c.track_id JOIN academic_teachers teacher ON teacher.id=$5 AND teacher.active JOIN academic_teacher_dormitories td ON td.teacher_id=teacher.id AND td.dormitory_id=c.dormitory_id WHERE c.id=$2 AND c.active IS TRUE AND c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) FOR SHARE OF c,slot,subject,teacher,td").bind(c.actor).bind(i.class_id).bind(i.slot_id).bind(i.subject_id).bind(i.teacher_id).fetch_optional(&mut *tx).await.map_err(|_|())?;
        if valid.is_none() {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "schedule.create")
                .await?;
            return Ok(R::NotFound);
        }
        if let Some(old) = i.replaces_schedule_id {
            let previous:Option<bool>=sqlx::query_scalar("SELECT s.active FROM academic_schedule_versions s JOIN academic_classes cl ON cl.id=s.class_id WHERE s.id=$2 AND cl.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) FOR UPDATE OF s").bind(c.actor).bind(old).fetch_optional(&mut *tx).await.map_err(|_|())?;
            match previous {
                None => {
                    tx.rollback().await.map_err(|_| ())?;
                    self.denied_schedule(c.actor, c.request, "schedule.create")
                        .await?;
                    return Ok(R::NotFound);
                }
                Some(false) => {
                    tx.rollback().await.map_err(|_| ())?;
                    self.denied_schedule(c.actor, c.request, "schedule.create")
                        .await?;
                    return Ok(R::Stale);
                }
                Some(true) => {}
            }
        }
        let conflicts=sqlx::query("SELECT s.id,c.dormitory_id,c.name AS class_name,t.name AS teacher_name,subject.name AS subject_name,slot.start_time::text AS start_time,slot.end_time::text AS end_time FROM academic_schedule_versions s JOIN academic_classes c ON c.id=s.class_id JOIN academic_teachers t ON t.id=s.teacher_id JOIN academic_subjects subject ON subject.id=s.subject_id JOIN academic_schedule_slots slot ON slot.id=s.slot_id JOIN academic_schedule_slots proposed ON proposed.id=$1 WHERE s.active AND s.day_of_week=$2 AND (s.class_id=$3 OR s.teacher_id=$4) AND ($5::uuid IS NULL OR s.id<>$5) AND slot.start_time<proposed.end_time AND proposed.start_time<slot.end_time ORDER BY s.id FOR UPDATE OF s").bind(i.slot_id).bind(i.day_of_week).bind(i.class_id).bind(i.teacher_id).bind(i.replaces_schedule_id).fetch_all(&mut *tx).await.map_err(|_|())?;
        if conflicts.len() > 100 {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "schedule.create")
                .await?;
            return Ok(R::Stale);
        }
        let has_access:bool=sqlx::query_scalar("SELECT NOT EXISTS(SELECT 1 FROM academic_schedule_versions s JOIN academic_classes cl ON cl.id=s.class_id JOIN academic_schedule_slots slot ON slot.id=s.slot_id JOIN academic_schedule_slots proposed ON proposed.id=$2 WHERE s.active AND s.day_of_week=$3 AND (s.class_id=$4 OR s.teacher_id=$5) AND ($6::uuid IS NULL OR s.id<>$6) AND slot.start_time<proposed.end_time AND proposed.start_time<slot.end_time AND cl.dormitory_id NOT IN (SELECT dormitory_id FROM access_manageable_dormitories($1)))").bind(c.actor).bind(i.slot_id).bind(i.day_of_week).bind(i.class_id).bind(i.teacher_id).bind(i.replaces_schedule_id).fetch_one(&mut *tx).await.map_err(|_|())?;
        if !has_access {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "schedule.create")
                .await?;
            return Ok(R::Forbidden);
        }
        let ids: Vec<Uuid> = conflicts
            .iter()
            .map(|row| row.try_get("id"))
            .collect::<Result<_, _>>()
            .map_err(|_| ())?;
        let decision = super::domain::conflict_decision(&ids, i.confirmed_conflict_ids.as_deref());
        if decision == super::domain::ConflictDecision::Stale {
            tx.rollback().await.map_err(|_| ())?;
            self.denied_schedule(c.actor, c.request, "schedule.create")
                .await?;
            return Ok(R::Stale);
        }
        if decision == super::domain::ConflictDecision::Preview {
            let rows=conflicts.into_iter().map(|row| -> Result<Value,()> { Ok(serde_json::json!({"id":row.try_get::<Uuid,_>("id").map_err(|_|())?,"dormitoryId":row.try_get::<Uuid,_>("dormitory_id").map_err(|_|())?,"className":row.try_get::<String,_>("class_name").map_err(|_|())?,"teacherName":row.try_get::<String,_>("teacher_name").map_err(|_|())?,"subjectName":row.try_get::<String,_>("subject_name").map_err(|_|())?,"startTime":row.try_get::<String,_>("start_time").map_err(|_|())?,"endTime":row.try_get::<String,_>("end_time").map_err(|_|())?})) }).collect::<Result<Vec<_>,_>>()?;
            sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'schedule.conflicts','success')").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).execute(&mut *tx).await.map_err(|_|())?;
            tx.commit().await.map_err(|_| ())?;
            return Ok(R::Conflicts(rows));
        }
        if !ids.is_empty() || i.replaces_schedule_id.is_some() {
            let can_update:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM access_effective_permissions($1) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory.schedule' AND a.action IN ('edit','update'))").bind(c.actor).fetch_one(&mut *tx).await.map_err(|_|())?;
            if !can_update {
                tx.rollback().await.map_err(|_| ())?;
                self.denied_schedule(c.actor, c.request, "schedule.create")
                    .await?;
                return Ok(R::Forbidden);
            }
            let mut closed_ids = ids;
            if let Some(old) = i.replaces_schedule_id {
                closed_ids.push(old);
            }
            sqlx::query("WITH closed AS (UPDATE academic_schedule_versions SET active=false,ended_at=clock_timestamp() WHERE id=ANY($1) RETURNING id) INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) SELECT gen_random_uuid(),$2,$3,'schedule.close','success',id FROM closed").bind(&closed_ids).bind(c.actor).bind(c.request).execute(&mut *tx).await.map_err(|_|())?;
        }
        let id = Uuid::new_v4();
        sqlx::query("INSERT INTO academic_schedule_versions(id,class_id,subject_id,teacher_id,slot_id,day_of_week,active,valid_from,time_basis,effective_from,source_schedule_id) VALUES($1,$2,$3,$4,$5,$6,true,clock_timestamp() AT TIME ZONE 'Asia/Jakarta','ASIA_JAKARTA',clock_timestamp(),$7)").bind(id).bind(i.class_id).bind(i.subject_id).bind(i.teacher_id).bind(i.slot_id).bind(i.day_of_week).bind(i.replaces_schedule_id).execute(&mut *tx).await.map_err(|_|())?;
        sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'schedule.create','success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(id).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(R::Created(id))
    }
    async fn list_schedules(
        &self,
        actor: Option<Uuid>,
        request: Uuid,
        q: &super::application::ValidatedScheduleQuery,
    ) -> Result<Option<(Vec<Value>, i64)>, ()> {
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.action='view' AND a.resource IN ('dormitory.schedule','teacher.schedule')))").bind(actor).fetch_one(&mut *tx).await.map_err(|_| ())?;
        if !allowed {
            sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'schedule.list','denied')").bind(Uuid::new_v4()).bind(actor).bind(request).execute(&mut *tx).await.map_err(|_| ())?;
            tx.commit().await.map_err(|_| ())?;
            return Ok(None);
        }
        let filter = " FROM academic_schedule_versions s JOIN academic_classes c ON c.id=s.class_id JOIN academic_dormitories d ON d.id=c.dormitory_id JOIN academic_subjects subject ON subject.id=s.subject_id JOIN academic_teachers teacher ON teacher.id=s.teacher_id JOIN academic_schedule_slots slot ON slot.id=s.slot_id WHERE c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) AND ($2='' OR position(lower($2) IN lower(c.name))>0 OR position(lower($2) IN lower(subject.name))>0 OR position(lower($2) IN lower(teacher.name))>0) AND ($3::uuid IS NULL OR d.id=$3) AND ($4::uuid IS NULL OR teacher.id=$4) AND ($5::uuid IS NULL OR c.id=$5) AND ($6::boolean IS NULL OR s.active=$6) AND ($7::smallint IS NULL OR s.day_of_week=$7) AND (EXISTS(SELECT 1 FROM access_effective_permissions($1) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='dormitory.schedule' AND a.action='view') OR (EXISTS(SELECT 1 FROM access_effective_permissions($1) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='teacher.schedule' AND a.action='view') AND ((teacher.active AND teacher.user_id=$1) OR EXISTS(SELECT 1 FROM academic_teacher_substitute_pairs pair JOIN academic_teachers substitute ON substitute.id=pair.substitute_teacher_id WHERE pair.primary_teacher_id=teacher.id AND teacher.active AND substitute.active AND substitute.user_id=$1 AND pair.valid_from<=now() AND (pair.valid_to IS NULL OR pair.valid_to>now())))))";
        let total: i64 =
            sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT count(*){filter}")))
                .bind(actor)
                .bind(&q.search)
                .bind(q.dormitory_id)
                .bind(q.teacher_id)
                .bind(q.class_id)
                .bind(q.active)
                .bind(q.day_of_week)
                .fetch_one(&mut *tx)
                .await
                .map_err(|_| ())?;
        let items: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            r#"WITH paged AS (
                SELECT s.id, c.id AS class_id, c.name AS class_name, d.id AS dormitory_id, d.name AS dormitory_name, d.group_scope,
                       subject.id AS subject_id, subject.name AS subject_name, teacher.id AS teacher_id, teacher.name AS teacher_name,
                       slot.id AS slot_id, slot.slot_number, slot.start_time, slot.end_time,
                       s.day_of_week, s.active, s.valid_from, s.valid_to, s.time_basis, s.ended_at, s.effective_from, s.source_schedule_id
                {filter}
                ORDER BY d.name, c.name, s.day_of_week, slot.start_time, s.id
                LIMIT $8 OFFSET $9
            ),
            today_submitted AS (
                SELECT DISTINCT a.class_id, a.slot_number
                FROM academic_attendance_sessions a
                WHERE a.attendance_date=(clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date
                UNION
                SELECT DISTINCT av.class_id, asl.slot_number
                FROM academic_legacy_attendance_records a
                JOIN academic_schedule_versions av ON av.id=a.schedule_id
                JOIN academic_schedule_slots asl ON asl.id=av.slot_id
                WHERE a.source_date_key=to_char(clock_timestamp() AT TIME ZONE 'Asia/Jakarta','YYYY-MM-DD')
            )
            SELECT json_build_object(
                'id',p.id,'classId',p.class_id,'className',p.class_name,
                'dormitoryId',p.dormitory_id,'dormitoryName',p.dormitory_name,'groupScope',p.group_scope,
                'subjectId',p.subject_id,'subjectName',p.subject_name,
                'teacherId',p.teacher_id,'teacherName',p.teacher_name,
                'slotId',p.slot_id,'slotNumber',p.slot_number,
                'startTime',to_char(p.start_time,'HH24:MI:SS'),'endTime',to_char(p.end_time,'HH24:MI:SS'),
                'dayOfWeek',p.day_of_week,'active',p.active,
                'validFrom',to_char(p.valid_from,'YYYY-MM-DD"T"HH24:MI:SS.US') || CASE WHEN p.time_basis='LEGACY_UTC' THEN 'Z' ELSE '' END,
                'validTo',CASE WHEN p.valid_to IS NULL THEN NULL ELSE to_char(p.valid_to,'YYYY-MM-DD"T"HH24:MI:SS.US') || CASE WHEN p.time_basis='LEGACY_UTC' THEN 'Z' ELSE '' END END,
                'timeBasis',p.time_basis,'invalidInterval',p.valid_to IS NOT NULL AND p.valid_to<p.valid_from,
                'endedAt',CASE WHEN p.ended_at IS NULL THEN NULL ELSE to_char(p.ended_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END,
                'effectiveFrom',CASE WHEN p.effective_from IS NULL THEN NULL ELSE to_char(p.effective_from AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END,
                'sourceScheduleId',p.source_schedule_id,
                'todayAttendanceSubmitted',(ts.class_id IS NOT NULL)
            )
            FROM paged p
            LEFT JOIN today_submitted ts ON ts.class_id=p.class_id AND ts.slot_number=p.slot_number
            ORDER BY p.dormitory_name, p.class_name, p.day_of_week, p.start_time, p.id"#
        )))
        .bind(actor)
        .bind(&q.search)
        .bind(q.dormitory_id)
        .bind(q.teacher_id)
        .bind(q.class_id)
        .bind(q.active)
        .bind(q.day_of_week)
        .bind(q.limit)
        .bind(q.offset)
        .fetch_all(&mut *tx)
        .await
        .map_err(|_| ())?;
        sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'schedule.list','success')").bind(Uuid::new_v4()).bind(actor).bind(request).execute(&mut *tx).await.map_err(|_| ())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(Some((items, total)))
    }
    async fn list_teachers(
        &self,
        actor: Option<Uuid>,
        request: Uuid,
        q: &super::application::ValidatedTeacherQuery,
    ) -> Result<Option<(Vec<Value>, i64)>, ()> {
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            .execute(&mut *tx)
            .await
            .map_err(|_| ())?;
        let allowed: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE (a.resource='teacher' OR a.resource='dormitory.teacher') AND a.action='view'))").bind(actor).fetch_one(&mut *tx).await.map_err(|_| ())?;
        if !allowed {
            sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'teacher.list','denied')").bind(Uuid::new_v4()).bind(actor).bind(request).execute(&mut *tx).await.map_err(|_| ())?;
            tx.commit().await.map_err(|_| ())?;
            return Ok(None);
        }
        let filter = " FROM academic_teachers t WHERE ($2='' OR position(lower($2) in lower(t.name))>0) AND ($3::uuid IS NULL OR EXISTS(SELECT 1 FROM academic_teacher_dormitories td WHERE td.teacher_id=t.id AND td.dormitory_id=$3 AND td.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)))) AND ($4::boolean IS NULL OR t.active=$4) AND (EXISTS(SELECT 1 FROM academic_teacher_dormitories td WHERE td.teacher_id=t.id AND td.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))) OR (NOT EXISTS(SELECT 1 FROM academic_teacher_dormitories td WHERE td.teacher_id=t.id) AND EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.all_dormitories AND (SELECT count(*) FROM access_user_groups g WHERE g.user_id=u.id)=2)))";
        let total: i64 =
            sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT count(*){filter}")))
                .bind(actor)
                .bind(&q.search)
                .bind(q.dormitory_id)
                .bind(q.active)
                .fetch_one(&mut *tx)
                .await
                .map_err(|_| ())?;
        let items:Vec<Value>=sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT json_build_object('id',t.id,'name',t.name,'active',t.active,'dormitories',COALESCE((SELECT json_agg(json_build_object('id',d.id,'name',d.name,'groupScope',d.group_scope) ORDER BY d.name,d.id) FROM academic_teacher_dormitories td JOIN academic_dormitories d ON d.id=td.dormitory_id WHERE td.teacher_id=t.id AND d.id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))),'[]'::json)){filter} ORDER BY t.name,t.id LIMIT $5 OFFSET $6"))).bind(actor).bind(&q.search).bind(q.dormitory_id).bind(q.active).bind(q.limit).bind(q.offset).fetch_all(&mut *tx).await.map_err(|_| ())?;
        sqlx::query("INSERT INTO academic_teacher_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'teacher.list','success')").bind(Uuid::new_v4()).bind(actor).bind(request).execute(&mut *tx).await.map_err(|_| ())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(Some((items, total)))
    }
}

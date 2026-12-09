use super::application::SubmitInput;
use sha2::{Digest, Sha256};
use sqlx::{PgPool, Row};
use uuid::Uuid;

pub enum SubmitResult {
    Created(Uuid),
    Replayed(Uuid),
    Forbidden,
    NotFound,
    Conflict,
}

pub async fn submit(
    pool: &PgPool,
    actor: Uuid,
    session: &[u8],
    csrf: &[u8],
    request: Uuid,
    input: &SubmitInput,
) -> Result<SubmitResult, sqlx::Error> {
    let mut entries: Vec<_> = input
        .records
        .iter()
        .map(|r| (r.student_id.to_string(), &r.status, &r.note))
        .collect();
    entries.sort_by(|a, b| a.0.cmp(&b.0));
    let bytes = serde_json::to_vec(&(input.schedule_id.to_string(), &input.date, entries))
        .map_err(|_| sqlx::Error::Protocol("request serialization".into()))?;
    let hash = Sha256::digest(bytes).to_vec();
    let mut tx = pool.begin().await?;
    for lock in [
        "sigap-access-admin-v1",
        "sigap-academic-structure-v1",
        "sigap-teacher-write-v1",
        "sigap-schedule-write-v1",
        "sigap-attendance-write-v1",
    ] {
        sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))")
            .bind(lock)
            .execute(&mut *tx)
            .await?;
    }
    sqlx::query("SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE")
        .bind(actor)
        .bind(session)
        .fetch_optional(&mut *tx)
        .await?;
    let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions ss ON ss.user_id=u.id WHERE u.id=$1 AND u.enabled AND ss.token_hash=$2 AND ss.csrf_hash=$3 AND ss.revoked_at IS NULL AND ss.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='attendance' AND a.action='create'))").bind(actor).bind(session).bind(csrf).fetch_one(&mut *tx).await?;
    if !allowed {
        tx.rollback().await?;
        return Ok(SubmitResult::Forbidden);
    }
    let previous:Option<(Vec<u8>,Uuid)>=sqlx::query_as("SELECT request_hash,session_id FROM academic_attendance_idempotency WHERE actor_id=$1 AND idempotency_key=$2").bind(actor).bind(input.idempotency_key).fetch_optional(&mut *tx).await?;
    if let Some((old, id)) = previous {
        let visible:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM academic_attendance_sessions a JOIN academic_classes c ON c.id=a.class_id WHERE a.id=$2 AND a.submitted_by_user_id=$1 AND c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)))").bind(actor).bind(id).fetch_one(&mut *tx).await?;
        if visible && old == hash {
            sqlx::query("INSERT INTO academic_attendance_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'attendance.submit','success',$4)").bind(Uuid::new_v4()).bind(actor).bind(request).bind(id).execute(&mut *tx).await?;
        }
        tx.commit().await?;
        return Ok(if !visible {
            SubmitResult::NotFound
        } else if old == hash {
            SubmitResult::Replayed(id)
        } else {
            SubmitResult::Conflict
        });
    }
    let row=sqlx::query(r#"SELECT c.id AS class_id,sl.slot_number,v.teacher_id AS primary_teacher_id,t.id AS actual_teacher_id,
 CASE
   WHEN t.id=v.teacher_id THEN 'PRIMARY'
   WHEN t.id IS NOT NULL AND EXISTS(SELECT 1 FROM academic_teacher_substitute_pairs p WHERE p.primary_teacher_id=v.teacher_id AND p.substitute_teacher_id=t.id AND p.valid_from<=clock_timestamp() AND (p.valid_to IS NULL OR p.valid_to>clock_timestamp())) THEN 'SUBSTITUTE'
   ELSE 'AUTHORIZED_OVERRIDE'
 END AS filled_by_mode
 FROM academic_schedule_versions v JOIN academic_classes c ON c.id=v.class_id
 JOIN academic_schedule_slots sl ON sl.id=v.slot_id JOIN academic_teachers primary_t ON primary_t.id=v.teacher_id
 LEFT JOIN academic_teachers t ON t.user_id=$1 AND t.active
 WHERE v.id=$2 AND v.active AND primary_t.active AND c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
 AND $3::text::date=(clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date
 AND v.day_of_week=EXTRACT(DOW FROM $3::text::date)::int
 AND (v.valid_to IS NULL OR v.valid_to>v.valid_from)
 AND NOT EXISTS(SELECT 1 FROM academic_schedule_versions ov JOIN academic_schedule_slots os ON os.id=ov.slot_id WHERE ov.id<>v.id AND ov.active AND ov.day_of_week=v.day_of_week AND (ov.class_id=v.class_id OR ov.teacher_id=v.teacher_id) AND os.start_time<sl.end_time AND sl.start_time<os.end_time
 AND ((ov.valid_to IS NOT NULL AND ov.valid_to<=ov.valid_from) OR ((CASE WHEN ov.time_basis='LEGACY_UTC' THEN ov.valid_from AT TIME ZONE 'UTC' ELSE ov.valid_from AT TIME ZONE 'Asia/Jakarta' END) < (($3::text::date+1)::timestamp AT TIME ZONE 'Asia/Jakarta') AND (ov.valid_to IS NULL OR (CASE WHEN ov.time_basis='LEGACY_UTC' THEN ov.valid_to AT TIME ZONE 'UTC' ELSE ov.valid_to AT TIME ZONE 'Asia/Jakarta' END) >= ($3::text::date::timestamp AT TIME ZONE 'Asia/Jakarta')))))
 AND (CASE WHEN v.time_basis='LEGACY_UTC' THEN (v.valid_from AT TIME ZONE 'UTC') ELSE (v.valid_from AT TIME ZONE 'Asia/Jakarta') END) < (($3::text::date+1)::timestamp AT TIME ZONE 'Asia/Jakarta')
 AND (v.valid_to IS NULL OR (CASE WHEN v.time_basis='LEGACY_UTC' THEN (v.valid_to AT TIME ZONE 'UTC') ELSE (v.valid_to AT TIME ZONE 'Asia/Jakarta') END) >= ($3::text::date::timestamp AT TIME ZONE 'Asia/Jakarta'))
 AND (
   (t.id IS NOT NULL AND (t.id=v.teacher_id OR EXISTS(SELECT 1 FROM academic_teacher_substitute_pairs p WHERE p.primary_teacher_id=v.teacher_id AND p.substitute_teacher_id=t.id AND p.valid_from<=clock_timestamp() AND (p.valid_to IS NULL OR p.valid_to>clock_timestamp()))))
   OR EXISTS(SELECT 1 FROM access_effective_permissions($1) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='attendance' AND a.action='correct')
 )"#).bind(actor).bind(input.schedule_id).bind(&input.date).fetch_optional(&mut *tx).await?;
    let Some(row) = row else {
        tx.rollback().await?;
        return Ok(SubmitResult::NotFound);
    };
    let class_id: Uuid = row.try_get("class_id")?;
    let slot: i32 = row.try_get("slot_number")?;
    let primary: Uuid = row.try_get("primary_teacher_id")?;
    let actual: Option<Uuid> = row.try_get("actual_teacher_id")?;
    let filled_by_mode: String = row.try_get("filled_by_mode")?;
    let root:Option<Uuid>=sqlx::query_scalar("WITH RECURSIVE chain AS (SELECT id,source_schedule_id FROM academic_schedule_versions WHERE id=$1 UNION SELECT s.id,s.source_schedule_id FROM academic_schedule_versions s JOIN chain c ON c.source_schedule_id=s.id) SELECT id FROM chain WHERE source_schedule_id IS NULL LIMIT 1").bind(input.schedule_id).fetch_optional(&mut *tx).await?;
    let Some(root) = root else {
        tx.rollback().await?;
        return Ok(SubmitResult::Conflict);
    };
    let exists:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM academic_legacy_attendance_records a JOIN academic_schedule_versions v ON v.id=a.schedule_id JOIN academic_schedule_slots sl ON sl.id=v.slot_id WHERE v.class_id=$1 AND sl.slot_number=$2 AND a.source_date_key=$3) OR EXISTS(SELECT 1 FROM academic_attendance_sessions WHERE attendance_date=$3::text::date AND ((class_id=$1 AND slot_number=$2) OR root_schedule_id=$4))").bind(class_id).bind(slot).bind(&input.date).bind(root).fetch_one(&mut *tx).await?;
    if exists {
        tx.rollback().await?;
        return Ok(SubmitResult::Conflict);
    }
    let roster:Vec<Uuid>=sqlx::query_scalar("SELECT s.id FROM academic_students s WHERE s.class_id=$1 AND s.status='ACTIVE' AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id=s.id) ORDER BY s.id FOR UPDATE").bind(class_id).fetch_all(&mut *tx).await?;
    let submitted: Vec<_> = input
        .records
        .iter()
        .map(|r| {
            (
                r.student_id,
                super::domain::AttendanceStatus::parse(&r.status),
            )
        })
        .collect();
    if !super::domain::complete_roster(&roster, &submitted) {
        tx.rollback().await?;
        return Ok(SubmitResult::Conflict);
    }
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO academic_attendance_sessions(id,class_id,schedule_id,root_schedule_id,slot_number,attendance_date,primary_teacher_id,actual_teacher_id,submitted_by_user_id,filled_by_mode) VALUES($1,$2,$3,$4,$5,$6::text::date,$7,$8,$9,$10)").bind(id).bind(class_id).bind(input.schedule_id).bind(root).bind(slot).bind(&input.date).bind(primary).bind(actual).bind(actor).bind(&filled_by_mode).execute(&mut *tx).await?;
    let student_ids: Vec<Uuid> = input.records.iter().map(|r| r.student_id).collect();
    let statuses: Vec<&str> = input.records.iter().map(|r| r.status.as_str()).collect();
    let notes: Vec<Option<&str>> = input.records.iter().map(|r| r.note.as_deref()).collect();
    sqlx::query("INSERT INTO academic_attendance_records(id,session_id,student_id,status,note) SELECT gen_random_uuid(),$1,entries.student_id,entries.status,entries.note FROM UNNEST($2::uuid[],$3::text[],$4::text[]) AS entries(student_id,status,note)")
        .bind(id).bind(&student_ids).bind(&statuses).bind(&notes).execute(&mut *tx).await?;
    let primary_status = if filled_by_mode == "PRIMARY" {
        "PRESENT"
    } else {
        "ABSENT"
    };
    sqlx::query("INSERT INTO academic_attendance_teacher_statuses(id,session_id,teacher_id,status,role_in_session) VALUES($1,$2,$3,$4,'PRIMARY')").bind(Uuid::new_v4()).bind(id).bind(primary).bind(primary_status).execute(&mut *tx).await?;
    if let Some(actual_teacher) = actual
        && actual_teacher != primary
    {
        let role_in_session = if filled_by_mode == "SUBSTITUTE" {
            "SUBSTITUTE"
        } else {
            "OVERRIDE"
        };
        sqlx::query("INSERT INTO academic_attendance_teacher_statuses(id,session_id,teacher_id,status,role_in_session) VALUES($1,$2,$3,'PRESENT',$4)").bind(Uuid::new_v4()).bind(id).bind(actual_teacher).bind(role_in_session).execute(&mut *tx).await?;
    }
    sqlx::query("INSERT INTO academic_attendance_idempotency(actor_id,idempotency_key,request_hash,session_id) VALUES($1,$2,$3,$4)").bind(actor).bind(input.idempotency_key).bind(hash).bind(id).execute(&mut *tx).await?;
    sqlx::query("INSERT INTO academic_attendance_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'attendance.submit','success',$4)").bind(Uuid::new_v4()).bind(actor).bind(request).bind(id).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(SubmitResult::Created(id))
}

#[derive(Clone)]
pub(crate) struct PgRepository {
    pub pool: PgPool,
}
impl PgRepository {
    async fn denied(
        &self,
        actor: Uuid,
        request: Uuid,
        action: &str,
    ) -> Result<(), super::application::SubmitFailure> {
        sqlx::query("INSERT INTO academic_attendance_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,$4,'denied')").bind(Uuid::new_v4()).bind(actor).bind(request).bind(action).execute(&self.pool).await.map_err(|_|super::application::SubmitFailure::Unavailable)?;
        Ok(())
    }
}
impl super::application::Repository for PgRepository {
    async fn correction_list(
        &self,
        actor: Uuid,
        request: Uuid,
        q: &super::application::CorrectionListQuery,
        limit: i64,
        offset: i64,
    ) -> Result<(Vec<serde_json::Value>, i64), super::application::SubmitFailure> {
        use super::application::SubmitFailure as F;
        let mut tx = self.pool.begin().await.map_err(|_| F::Unavailable)?;
        sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            .execute(&mut *tx)
            .await
            .map_err(|_| F::Unavailable)?;
        let permitted:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='attendance' AND a.action='correct'))").bind(actor).fetch_one(&mut *tx).await.map_err(|_|F::Unavailable)?;
        if !permitted {
            tx.rollback().await.map_err(|_| F::Unavailable)?;
            self.denied(actor, request, "attendance.correction_list")
                .await?;
            return Err(F::Forbidden);
        }
        let visible:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM academic_classes WHERE id=$2 AND dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)))").bind(actor).bind(q.class_id).fetch_one(&mut *tx).await.map_err(|_|F::Unavailable)?;
        if !visible {
            tx.rollback().await.map_err(|_| F::Unavailable)?;
            self.denied(actor, request, "attendance.correction_list")
                .await?;
            return Err(F::NotFound);
        }
        let source = r#"WITH records AS (
          SELECT r.id,r.student_id,s.name,r.status,r.revision,a.id AS session_id,a.schedule_id,a.slot_number,'CURRENT'::text AS source,false AS needs_reconciliation
          FROM academic_attendance_records r JOIN academic_attendance_sessions a ON a.id=r.session_id
          JOIN academic_students s ON s.id=r.student_id JOIN academic_classes c ON c.id=a.class_id JOIN academic_dormitories d ON d.id=c.dormitory_id
          WHERE a.class_id=$2 AND a.attendance_date=$3::text::date AND d.group_scope=s.group_scope AND c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
          UNION ALL
          SELECT r.id,r.student_id,s.name,r.status,r.revision,NULL::uuid,v.id,sl.slot_number,'LEGACY'::text,
            EXISTS(SELECT 1 FROM academic_legacy_attendance_records o JOIN academic_schedule_versions ov ON ov.id=o.schedule_id JOIN academic_schedule_slots os ON os.id=ov.slot_id WHERE o.id<>r.id AND o.student_id=r.student_id AND o.source_date_key=r.source_date_key AND ov.class_id=v.class_id AND os.slot_number=sl.slot_number)
          FROM academic_legacy_attendance_records r JOIN academic_schedule_versions v ON v.id=r.schedule_id JOIN academic_schedule_slots sl ON sl.id=v.slot_id
          JOIN academic_students s ON s.id=r.student_id JOIN academic_classes c ON c.id=v.class_id JOIN academic_dormitories d ON d.id=c.dormitory_id
          WHERE v.class_id=$2 AND r.source_date_key=$3 AND d.group_scope=s.group_scope AND c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id=s.id)
        )"#;
        let total: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "{source} SELECT count(*) FROM records"
        )))
        .bind(actor)
        .bind(q.class_id)
        .bind(&q.date)
        .fetch_one(&mut *tx)
        .await
        .map_err(|_| F::Unavailable)?;
        let rows:Vec<serde_json::Value>=sqlx::query_scalar(sqlx::AssertSqlSafe(format!("{source} SELECT json_build_object('recordId',id,'studentId',student_id,'name',name,'status',status,'revision',revision,'sessionId',session_id,'scheduleId',schedule_id,'slotNumber',slot_number,'source',source,'needsReconciliation',needs_reconciliation) FROM records ORDER BY slot_number,name,id LIMIT $4 OFFSET $5"))).bind(actor).bind(q.class_id).bind(&q.date).bind(limit).bind(offset).fetch_all(&mut *tx).await.map_err(|_|F::Unavailable)?;
        sqlx::query("INSERT INTO academic_attendance_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'attendance.correction_list','success')").bind(Uuid::new_v4()).bind(actor).bind(request).execute(&mut *tx).await.map_err(|_|F::Unavailable)?;
        tx.commit().await.map_err(|_| F::Unavailable)?;
        Ok((rows, total))
    }
    async fn monitor(
        &self,
        actor: Uuid,
        request: Uuid,
        query: &super::application::ValidatedMonitorQuery,
    ) -> Result<
        (
            Vec<serde_json::Value>,
            i64,
            super::application::MonitorSummary,
        ),
        super::application::SubmitFailure,
    > {
        use super::application::{MonitorSummary, SubmitFailure as F};
        let mut tx = self.pool.begin().await.map_err(|_| F::Unavailable)?;
        sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            .execute(&mut *tx)
            .await
            .map_err(|_| F::Unavailable)?;
        let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='attendance' AND a.action='monitor'))").bind(actor).fetch_one(&mut *tx).await.map_err(|_|F::Unavailable)?;
        if !allowed {
            tx.rollback().await.map_err(|_| F::Unavailable)?;
            self.denied(actor, request, "attendance.monitor").await?;
            return Err(F::Forbidden);
        }
        let evaluated_cte = r#"WITH evaluated AS (
          SELECT
            v.id AS schedule_id,
            c.id AS class_id,
            c.name AS class_name,
            d.id AS dormitory_id,
            d.name AS dormitory_name,
            subject.name AS subject_name,
            teacher.name AS teacher_name,
            sl.slot_number,
            CASE
              WHEN (v.valid_to IS NOT NULL AND v.valid_to<=v.valid_from)
                OR EXISTS(SELECT 1 FROM academic_schedule_versions ov JOIN academic_schedule_slots os ON os.id=ov.slot_id WHERE ov.id<>v.id AND ov.active AND ov.day_of_week=v.day_of_week AND (ov.class_id=v.class_id OR ov.teacher_id=v.teacher_id) AND os.start_time<sl.end_time AND sl.start_time<os.end_time AND ((ov.valid_to IS NOT NULL AND ov.valid_to<=ov.valid_from) OR ((CASE WHEN ov.time_basis='LEGACY_UTC' THEN ov.valid_from AT TIME ZONE 'UTC' ELSE ov.valid_from AT TIME ZONE 'Asia/Jakarta' END) < (((clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date+1)::timestamp AT TIME ZONE 'Asia/Jakarta') AND (ov.valid_to IS NULL OR (CASE WHEN ov.time_basis='LEGACY_UTC' THEN ov.valid_to AT TIME ZONE 'UTC' ELSE ov.valid_to AT TIME ZONE 'Asia/Jakarta' END) >= ((clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date::timestamp AT TIME ZONE 'Asia/Jakarta')))))
              THEN 'NEEDS_RECONCILIATION'
              WHEN EXISTS(SELECT 1 FROM academic_attendance_sessions a WHERE a.attendance_date=(clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date AND ((a.class_id=c.id AND a.slot_number=sl.slot_number) OR a.root_schedule_id IN (WITH RECURSIVE chain AS (SELECT id,source_schedule_id FROM academic_schedule_versions WHERE id=v.id UNION SELECT q.id,q.source_schedule_id FROM academic_schedule_versions q JOIN chain x ON x.source_schedule_id=q.id) SELECT id FROM chain WHERE source_schedule_id IS NULL)))
                OR EXISTS(SELECT 1 FROM academic_legacy_attendance_records a JOIN academic_schedule_versions av ON av.id=a.schedule_id JOIN academic_schedule_slots asl ON asl.id=av.slot_id WHERE av.class_id=c.id AND asl.slot_number=sl.slot_number AND a.source_date_key=to_char(clock_timestamp() AT TIME ZONE 'Asia/Jakarta','YYYY-MM-DD'))
              THEN 'SAVED'
              ELSE 'OPEN'
            END AS state
          FROM academic_schedule_versions v
          JOIN academic_classes c ON c.id=v.class_id
          JOIN academic_dormitories d ON d.id=c.dormitory_id
          JOIN academic_schedule_slots sl ON sl.id=v.slot_id
          JOIN academic_subjects subject ON subject.id=v.subject_id
          JOIN academic_teachers teacher ON teacher.id=v.teacher_id
          WHERE v.active
            AND c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
            AND ($2::uuid IS NULL OR d.id=$2)
            AND ($3::text IS NULL OR position(lower($3) IN lower(c.name))>0 OR position(lower($3) IN lower(d.name))>0 OR position(lower($3) IN lower(subject.name))>0 OR position(lower($3) IN lower(teacher.name))>0)
            AND v.day_of_week=EXTRACT(DOW FROM (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date)::int
            AND ((v.valid_to IS NOT NULL AND v.valid_to<=v.valid_from) OR ((CASE WHEN v.time_basis='LEGACY_UTC' THEN v.valid_from AT TIME ZONE 'UTC' ELSE v.valid_from AT TIME ZONE 'Asia/Jakarta' END) < (((clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date+1)::timestamp AT TIME ZONE 'Asia/Jakarta') AND (v.valid_to IS NULL OR (CASE WHEN v.time_basis='LEGACY_UTC' THEN v.valid_to AT TIME ZONE 'UTC' ELSE v.valid_to AT TIME ZONE 'Asia/Jakarta' END) >= ((clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date::timestamp AT TIME ZONE 'Asia/Jakarta'))))
        )"#;
        let (open_count, saved_count, recon_count, summary_total): (i64, i64, i64, i64) =
            sqlx::query_as(sqlx::AssertSqlSafe(format!(
                "{evaluated_cte} SELECT count(*) FILTER (WHERE state='OPEN'), count(*) FILTER (WHERE state='SAVED'), count(*) FILTER (WHERE state='NEEDS_RECONCILIATION'), count(*) FROM evaluated"
            )))
            .bind(actor)
            .bind(query.dormitory_id)
            .bind(&query.search)
            .fetch_one(&mut *tx)
            .await
            .map_err(|_| F::Unavailable)?;
        let total: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "{evaluated_cte} SELECT count(*) FROM evaluated WHERE ($4::text IS NULL OR state=$4)"
        )))
        .bind(actor)
        .bind(query.dormitory_id)
        .bind(&query.search)
        .bind(&query.state)
        .fetch_one(&mut *tx)
        .await
        .map_err(|_| F::Unavailable)?;
        let rows: Vec<serde_json::Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            r#"{evaluated_cte} SELECT json_build_object(
                'scheduleId', schedule_id,
                'classId', class_id,
                'className', class_name,
                'dormitoryId', dormitory_id,
                'dormitoryName', dormitory_name,
                'subjectName', subject_name,
                'teacherName', teacher_name,
                'slotNumber', slot_number,
                'state', state
            ) FROM evaluated
            WHERE ($4::text IS NULL OR state=$4)
            ORDER BY dormitory_name, class_name, slot_number, schedule_id
            LIMIT $5 OFFSET $6"#
        )))
        .bind(actor)
        .bind(query.dormitory_id)
        .bind(&query.search)
        .bind(&query.state)
        .bind(query.limit)
        .bind(query.offset)
        .fetch_all(&mut *tx)
        .await
        .map_err(|_| F::Unavailable)?;
        sqlx::query("INSERT INTO academic_attendance_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'attendance.monitor','success')").bind(Uuid::new_v4()).bind(actor).bind(request).execute(&mut *tx).await.map_err(|_|F::Unavailable)?;
        tx.commit().await.map_err(|_| F::Unavailable)?;
        Ok((
            rows,
            total,
            MonitorSummary {
                open: open_count,
                saved: saved_count,
                needs_reconciliation: recon_count,
                total: summary_total,
            },
        ))
    }
    async fn correct(
        &self,
        c: super::application::Context<'_>,
        record: Uuid,
        input: &super::application::CorrectionInput,
    ) -> Result<(), super::application::SubmitFailure> {
        use super::application::SubmitFailure as F;
        let mut tx = self.pool.begin().await.map_err(|_| F::Unavailable)?;
        for lock in ["sigap-access-admin-v1", "sigap-attendance-write-v1"] {
            sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))")
                .bind(lock)
                .execute(&mut *tx)
                .await
                .map_err(|_| F::Unavailable)?;
        }
        sqlx::query(
            "SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE",
        )
        .bind(c.actor)
        .bind(c.session)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|_| F::Unavailable)?;
        let permitted:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions ss ON ss.user_id=u.id WHERE u.id=$1 AND u.enabled AND ss.token_hash=$2 AND ss.csrf_hash=$3 AND ss.revoked_at IS NULL AND ss.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='attendance' AND a.action='correct'))").bind(c.actor).bind(c.session).bind(c.csrf).fetch_one(&mut *tx).await.map_err(|_|F::Unavailable)?;
        if !permitted {
            tx.rollback().await.map_err(|_| F::Unavailable)?;
            self.denied(c.actor, c.request, "attendance.correct")
                .await?;
            return Err(F::Forbidden);
        }
        let existing:Option<(String,Option<String>,i32)>=sqlx::query_as("SELECT r.status,r.note,r.revision FROM academic_attendance_records r JOIN academic_attendance_sessions a ON a.id=r.session_id JOIN academic_classes c ON c.id=a.class_id JOIN academic_dormitories d ON d.id=c.dormitory_id JOIN academic_students s ON s.id=r.student_id WHERE r.id=$2 AND d.group_scope=s.group_scope AND c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) FOR UPDATE OF r").bind(c.actor).bind(record).fetch_optional(&mut *tx).await.map_err(|_|F::Unavailable)?;
        let (old_status, old_note, revision, is_legacy) = if let Some((status, note, revision)) =
            existing
        {
            (status, note, revision, false)
        } else {
            let historical:Option<(String,Option<String>,i32)>=sqlx::query_as("SELECT r.status,r.note,r.revision FROM academic_legacy_attendance_records r JOIN academic_schedule_versions v ON v.id=r.schedule_id JOIN academic_classes c ON c.id=v.class_id JOIN academic_dormitories d ON d.id=c.dormitory_id JOIN academic_students s ON s.id=r.student_id WHERE r.id=$2 AND d.group_scope=s.group_scope AND c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id=s.id) FOR UPDATE OF r").bind(c.actor).bind(record).fetch_optional(&mut *tx).await.map_err(|_|F::Unavailable)?;
            let Some((status, note, revision)) = historical else {
                tx.rollback().await.map_err(|_| F::Unavailable)?;
                self.denied(c.actor, c.request, "attendance.correct")
                    .await?;
                return Err(F::NotFound);
            };
            (status, note, revision, true)
        };
        if revision != input.expected_revision {
            tx.rollback().await.map_err(|_| F::Unavailable)?;
            self.denied(c.actor, c.request, "attendance.correct")
                .await?;
            return Err(F::Conflict);
        }
        let update = if is_legacy {
            "UPDATE academic_legacy_attendance_records SET status=$2,revision=revision+1 WHERE id=$1"
        } else {
            "UPDATE academic_attendance_records SET status=$2,revision=revision+1 WHERE id=$1"
        };
        sqlx::query(update)
            .bind(record)
            .bind(&input.status)
            .execute(&mut *tx)
            .await
            .map_err(|_| F::Unavailable)?;
        if is_legacy {
            sqlx::query("INSERT INTO academic_legacy_attendance_corrections(id,record_id,actor_id,old_status,new_status,reason) VALUES($1,$2,$3,$4,$5,$6)").bind(Uuid::new_v4()).bind(record).bind(c.actor).bind(&old_status).bind(&input.status).bind(input.reason.trim()).execute(&mut *tx).await.map_err(|_|F::Unavailable)?;
        } else {
            sqlx::query("INSERT INTO academic_attendance_corrections(id,record_id,actor_id,old_status,new_status,old_note,new_note,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8)").bind(Uuid::new_v4()).bind(record).bind(c.actor).bind(&old_status).bind(&input.status).bind(&old_note).bind(&old_note).bind(input.reason.trim()).execute(&mut *tx).await.map_err(|_|F::Unavailable)?;
        }
        sqlx::query("INSERT INTO academic_attendance_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'attendance.correct','success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(record).execute(&mut *tx).await.map_err(|_|F::Unavailable)?;
        tx.commit().await.map_err(|_| F::Unavailable)?;
        Ok(())
    }
    async fn preview(
        &self,
        actor: Uuid,
        request: Uuid,
        query: &super::application::PreviewQuery,
    ) -> Result<serde_json::Value, super::application::SubmitFailure> {
        use super::application::SubmitFailure as F;
        let mut tx = self.pool.begin().await.map_err(|_| F::Unavailable)?;
        sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            .execute(&mut *tx)
            .await
            .map_err(|_| F::Unavailable)?;
        let permitted:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='attendance' AND a.action='view'))").bind(actor).fetch_one(&mut *tx).await.map_err(|_|F::Unavailable)?;
        if !permitted {
            tx.rollback().await.map_err(|_| F::Unavailable)?;
            self.denied(actor, request, "attendance.preview").await?;
            return Err(F::Forbidden);
        }
        let row=sqlx::query(r#"SELECT c.id AS class_id, c.name AS class_name, d.name AS dormitory_name, subj.name AS subject_name, primary_t.name AS teacher_name, sl.slot_number, sl.start_time::text AS slot_start, sl.end_time::text AS slot_end, to_char(sl.start_time, 'HH24:MI') AS start_hhmm, to_char(sl.end_time, 'HH24:MI') AS end_hhmm FROM academic_schedule_versions v
          JOIN academic_classes c ON c.id=v.class_id JOIN academic_dormitories d ON d.id=c.dormitory_id JOIN academic_subjects subj ON subj.id=v.subject_id JOIN academic_schedule_slots sl ON sl.id=v.slot_id
          JOIN academic_teachers primary_t ON primary_t.id=v.teacher_id LEFT JOIN academic_teachers t ON t.user_id=$1 AND t.active
          WHERE v.id=$2 AND v.active AND primary_t.active AND c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
          AND $3::text::date=(clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date AND v.day_of_week=EXTRACT(DOW FROM $3::text::date)::int
          AND (v.valid_to IS NULL OR v.valid_to>v.valid_from)
 AND NOT EXISTS(SELECT 1 FROM academic_schedule_versions ov JOIN academic_schedule_slots os ON os.id=ov.slot_id WHERE ov.id<>v.id AND ov.active AND ov.day_of_week=v.day_of_week AND (ov.class_id=v.class_id OR ov.teacher_id=v.teacher_id) AND os.start_time<sl.end_time AND sl.start_time<os.end_time
 AND ((ov.valid_to IS NOT NULL AND ov.valid_to<=ov.valid_from) OR ((CASE WHEN ov.time_basis='LEGACY_UTC' THEN ov.valid_from AT TIME ZONE 'UTC' ELSE ov.valid_from AT TIME ZONE 'Asia/Jakarta' END) < (($3::text::date+1)::timestamp AT TIME ZONE 'Asia/Jakarta') AND (ov.valid_to IS NULL OR (CASE WHEN ov.time_basis='LEGACY_UTC' THEN ov.valid_to AT TIME ZONE 'UTC' ELSE ov.valid_to AT TIME ZONE 'Asia/Jakarta' END) >= ($3::text::date::timestamp AT TIME ZONE 'Asia/Jakarta')))))
          AND (CASE WHEN v.time_basis='LEGACY_UTC' THEN (v.valid_from AT TIME ZONE 'UTC') ELSE (v.valid_from AT TIME ZONE 'Asia/Jakarta') END) < (($3::text::date+1)::timestamp AT TIME ZONE 'Asia/Jakarta')
          AND (v.valid_to IS NULL OR (CASE WHEN v.time_basis='LEGACY_UTC' THEN (v.valid_to AT TIME ZONE 'UTC') ELSE (v.valid_to AT TIME ZONE 'Asia/Jakarta') END) >= ($3::text::date::timestamp AT TIME ZONE 'Asia/Jakarta'))
          AND (
            (t.id IS NOT NULL AND (t.id=v.teacher_id OR EXISTS(SELECT 1 FROM academic_teacher_substitute_pairs p WHERE p.primary_teacher_id=v.teacher_id AND p.substitute_teacher_id=t.id AND p.valid_from<=clock_timestamp() AND (p.valid_to IS NULL OR p.valid_to>clock_timestamp()))))
            OR EXISTS(SELECT 1 FROM access_effective_permissions($1) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='attendance' AND a.action='correct')
          )"#).bind(actor).bind(query.schedule_id).bind(&query.date).fetch_optional(&mut *tx).await.map_err(|_|F::Unavailable)?;
        let Some(row) = row else {
            tx.rollback().await.map_err(|_| F::Unavailable)?;
            self.denied(actor, request, "attendance.preview").await?;
            return Err(F::NotFound);
        };
        let class_id: Uuid = row.try_get("class_id").map_err(|_| F::Unavailable)?;
        let class_name: String = row.try_get("class_name").map_err(|_| F::Unavailable)?;
        let dormitory_name: String = row.try_get("dormitory_name").map_err(|_| F::Unavailable)?;
        let subject_name: String = row.try_get("subject_name").map_err(|_| F::Unavailable)?;
        let teacher_name: String = row.try_get("teacher_name").map_err(|_| F::Unavailable)?;
        let slot: i32 = row.try_get("slot_number").map_err(|_| F::Unavailable)?;
        let slot_start: String = row.try_get("slot_start").map_err(|_| F::Unavailable)?;
        let slot_end: String = row.try_get("slot_end").map_err(|_| F::Unavailable)?;
        let start_hhmm: String = row.try_get("start_hhmm").map_err(|_| F::Unavailable)?;
        let end_hhmm: String = row.try_get("end_hhmm").map_err(|_| F::Unavailable)?;
        let root:Option<Uuid>=sqlx::query_scalar("WITH RECURSIVE chain AS (SELECT id,source_schedule_id FROM academic_schedule_versions WHERE id=$1 UNION SELECT s.id,s.source_schedule_id FROM academic_schedule_versions s JOIN chain c ON c.source_schedule_id=s.id) SELECT id FROM chain WHERE source_schedule_id IS NULL LIMIT 1").bind(query.schedule_id).fetch_optional(&mut *tx).await.map_err(|_|F::Unavailable)?;
        let Some(root) = root else {
            tx.rollback().await.map_err(|_| F::Unavailable)?;
            self.denied(actor, request, "attendance.preview").await?;
            return Err(F::Conflict);
        };
        let sessions:Vec<(Uuid,Uuid)>=sqlx::query_as("SELECT id,class_id FROM academic_attendance_sessions WHERE attendance_date=$3::text::date AND ((class_id=$1 AND slot_number=$2) OR root_schedule_id=$4) LIMIT 2").bind(class_id).bind(slot).bind(&query.date).bind(root).fetch_all(&mut *tx).await.map_err(|_|F::Unavailable)?;
        if sessions.len() > 1 {
            tx.rollback().await.map_err(|_| F::Unavailable)?;
            self.denied(actor, request, "attendance.preview").await?;
            return Err(F::Conflict);
        }
        let legacy:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM academic_legacy_attendance_records a JOIN academic_schedule_versions v ON v.id=a.schedule_id JOIN academic_schedule_slots sl ON sl.id=v.slot_id WHERE v.class_id=$1 AND sl.slot_number=$2 AND a.source_date_key=$3)").bind(class_id).bind(slot).bind(&query.date).fetch_one(&mut *tx).await.map_err(|_|F::Unavailable)?;
        let already = legacy || !sessions.is_empty();
        let rows: Vec<serde_json::Value> = if let Some((session_id, stored_class)) =
            sessions.first()
        {
            if *stored_class != class_id {
                Vec::new()
            } else {
                sqlx::query_scalar("SELECT json_build_object('recordId',r.id,'studentId',s.id,'name',s.name,'status',r.status,'revision',r.revision,'defaultSource',NULL,'permitConflict',false) FROM academic_attendance_records r JOIN academic_students s ON s.id=r.student_id WHERE r.session_id=$1 ORDER BY s.name,s.id LIMIT 501").bind(session_id).fetch_all(&mut *tx).await.map_err(|_|F::Unavailable)?
            }
        } else if legacy {
            Vec::new()
        } else {
            sqlx::query_scalar(r#"SELECT json_build_object('recordId',NULL,'studentId',s.id,'name',s.name,
                'status',CASE WHEN p.variants=1 THEN p.status ELSE NULL END,'revision',NULL,
                'defaultSource',CASE WHEN p.variants=1 THEN p.source ELSE NULL END,
                'permitConflict',p.variants>1)
              FROM academic_students s LEFT JOIN LATERAL (
                SELECT count(DISTINCT combined.status) AS variants,
                       min(combined.status) AS status,
                       CASE
                         WHEN bool_or(combined.src='HEALTH_VISIT') THEN 'HEALTH_VISIT'
                         WHEN bool_or(combined.src='SECURITY_GATE') THEN 'SECURITY_GATE'
                         ELSE 'LEGACY_PERMIT'
                       END AS source
                FROM (
                  SELECT x.status, 'LEGACY_PERMIT'::text AS src
                  FROM academic_legacy_permits x WHERE x.student_id=s.id
                    AND (cardinality(x.allowed_slots)=0 OR $2=ANY(x.allowed_slots))
                    AND (x.end_at IS NULL OR x.end_at>=x.start_at)
                    AND (x.start_at AT TIME ZONE 'UTC') < (($3::text::date+1)::timestamp AT TIME ZONE 'Asia/Jakarta')
                    AND (x.end_at IS NULL OR (x.end_at AT TIME ZONE 'UTC') >= ($3::text::date::timestamp AT TIME ZONE 'Asia/Jakarta'))
                  UNION ALL
                  SELECT 'PERMIT'::text AS status, 'SECURITY_GATE'::text AS src
                  FROM security_gate_passes gp WHERE gp.student_id=s.id
                    AND gp.departed_at < (($3::text::date::timestamp + $5::text::time) AT TIME ZONE 'Asia/Jakarta')
                    AND (gp.returned_at IS NULL OR gp.returned_at > (($3::text::date::timestamp + $4::text::time) AT TIME ZONE 'Asia/Jakarta'))
                  UNION ALL
                  SELECT 'SICK'::text AS status, 'HEALTH_VISIT'::text AS src
                  FROM health_visits hv WHERE hv.student_id=s.id
                    AND hv.arrived_at < (($3::text::date::timestamp + $5::text::time) AT TIME ZONE 'Asia/Jakarta')
                    AND (hv.returned_at IS NULL OR hv.returned_at > (($3::text::date::timestamp + $4::text::time) AT TIME ZONE 'Asia/Jakarta'))
                ) combined
              ) p ON true
              WHERE s.class_id=$1 AND s.status='ACTIVE' AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id=s.id)
              ORDER BY s.name,s.id LIMIT 501"#).bind(class_id).bind(slot).bind(&query.date).bind(&slot_start).bind(&slot_end).fetch_all(&mut *tx).await.map_err(|_|F::Unavailable)?
        };
        if rows.len() > 500 {
            tx.rollback().await.map_err(|_| F::Unavailable)?;
            self.denied(actor, request, "attendance.preview").await?;
            return Err(F::Conflict);
        }
        sqlx::query("INSERT INTO academic_attendance_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'attendance.preview','success')").bind(Uuid::new_v4()).bind(actor).bind(request).execute(&mut *tx).await.map_err(|_|F::Unavailable)?;
        tx.commit().await.map_err(|_| F::Unavailable)?;
        Ok(serde_json::json!({
            "scheduleId": query.schedule_id,
            "date": query.date,
            "alreadySubmitted": already,
            "schedule": {
                "classId": class_id,
                "className": class_name,
                "dormitoryName": dormitory_name,
                "subjectName": subject_name,
                "teacherName": teacher_name,
                "slotNumber": slot,
                "startTime": start_hhmm,
                "endTime": end_hhmm,
            },
            "records": rows
        }))
    }
    async fn invalid(
        &self,
        actor: Uuid,
        request: Uuid,
        action: &str,
    ) -> Result<(), super::application::SubmitFailure> {
        sqlx::query("INSERT INTO academic_attendance_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,$4,'denied')").bind(Uuid::new_v4()).bind(actor).bind(request).bind(action).execute(&self.pool).await.map_err(|_| super::application::SubmitFailure::Unavailable)?;
        Ok(())
    }
    async fn submit(
        &self,
        c: super::application::Context<'_>,
        input: &SubmitInput,
    ) -> Result<super::application::SubmitOutcome, super::application::SubmitFailure> {
        use super::application::{SubmitFailure as F, SubmitOutcome as O};
        let result = submit(&self.pool, c.actor, c.session, c.csrf, c.request, input)
            .await
            .map_err(|_| F::Unavailable)?;
        match result {
            SubmitResult::Created(id) => Ok(O::Created(id)),
            SubmitResult::Replayed(id) => Ok(O::Replayed(id)),
            denied => {
                sqlx::query("INSERT INTO academic_attendance_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'attendance.submit','denied')").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).execute(&self.pool).await.map_err(|_|F::Unavailable)?;
                Err(match denied {
                    SubmitResult::Forbidden => F::Forbidden,
                    SubmitResult::NotFound => F::NotFound,
                    _ => F::Conflict,
                })
            }
        }
    }
    async fn teacher_list(
        &self,
        actor: Uuid,
        request: Uuid,
        q: &super::application::TeacherAttendanceQuery,
        limit: i64,
        offset: i64,
    ) -> Result<(Vec<serde_json::Value>, i64), super::application::SubmitFailure> {
        use super::application::SubmitFailure as F;
        let mut tx = self.pool.begin().await.map_err(|_| F::Unavailable)?;
        sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            .execute(&mut *tx)
            .await
            .map_err(|_| F::Unavailable)?;
        let staff_view: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE (a.resource='attendance' AND a.action IN ('monitor','correct')) OR (a.resource IN ('teacher','dormitory.teacher','dormitory.schedule') AND a.action='view')))",
        )
        .bind(actor)
        .fetch_one(&mut *tx)
        .await
        .map_err(|_| F::Unavailable)?;
        let self_teacher: Option<Uuid> = if staff_view {
            None
        } else {
            let teacher_perm: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE (a.resource='attendance' AND a.action='view') OR (a.resource='teacher.schedule' AND a.action='view')))",
            )
            .bind(actor)
            .fetch_one(&mut *tx)
            .await
            .map_err(|_| F::Unavailable)?;
            if !teacher_perm {
                tx.rollback().await.map_err(|_| F::Unavailable)?;
                self.denied(actor, request, "attendance.teacher_list")
                    .await?;
                return Err(F::Forbidden);
            }
            let tid: Option<Uuid> = sqlx::query_scalar(
                "SELECT id FROM academic_teachers WHERE user_id=$1 AND active LIMIT 1",
            )
            .bind(actor)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|_| F::Unavailable)?;
            if tid.is_none() {
                tx.rollback().await.map_err(|_| F::Unavailable)?;
                self.denied(actor, request, "attendance.teacher_list")
                    .await?;
                return Err(F::Forbidden);
            }
            tid
        };

        let effective_teacher_filter = if let Some(own) = self_teacher {
            if let Some(requested) = q.teacher_id
                && requested != own
            {
                sqlx::query("INSERT INTO academic_attendance_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'attendance.teacher_list','success')")
                    .bind(Uuid::new_v4()).bind(actor).bind(request).execute(&mut *tx).await.map_err(|_| F::Unavailable)?;
                tx.commit().await.map_err(|_| F::Unavailable)?;
                return Ok((Vec::new(), 0));
            }
            Some(own)
        } else {
            q.teacher_id
        };

        let source = r#"WITH rows AS (
          SELECT ts.id, ts.teacher_id, t.name AS teacher_name, a.schedule_id, c.id AS class_id, c.name AS class_name,
            d.id AS dormitory_id, d.name AS dormitory_name, sub.name AS subject_name, a.slot_number,
            to_char(a.attendance_date,'YYYY-MM-DD') AS date_key, ts.status, NULL::text AS source_status,
            'CURRENT'::text AS source, ts.role_in_session, a.filled_by_mode, ts.revision, false AS legacy_absent_disclaimer
          FROM academic_attendance_teacher_statuses ts
          JOIN academic_attendance_sessions a ON a.id=ts.session_id
          JOIN academic_teachers t ON t.id=ts.teacher_id
          JOIN academic_schedule_versions v ON v.id=a.schedule_id
          JOIN academic_subjects sub ON sub.id=v.subject_id
          JOIN academic_classes c ON c.id=a.class_id
          JOIN academic_dormitories d ON d.id=c.dormitory_id
          WHERE c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
          UNION ALL
          SELECT r.id, r.teacher_id, t.name AS teacher_name, r.schedule_id, c.id AS class_id, c.name AS class_name,
            d.id AS dormitory_id, d.name AS dormitory_name, sub.name AS subject_name, sl.slot_number,
            r.source_date_key AS date_key, r.status, r.source_status,
            'LEGACY'::text AS source, NULL::text AS role_in_session, NULL::text AS filled_by_mode, r.revision,
            (r.source_status='ABSENT') AS legacy_absent_disclaimer
          FROM academic_legacy_teacher_attendance_records r
          JOIN academic_teachers t ON t.id=r.teacher_id
          JOIN academic_schedule_versions v ON v.id=r.schedule_id
          JOIN academic_schedule_slots sl ON sl.id=v.slot_id
          JOIN academic_subjects sub ON sub.id=v.subject_id
          JOIN academic_classes c ON c.id=v.class_id
          JOIN academic_dormitories d ON d.id=c.dormitory_id
          WHERE c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
        )"#;
        let filter = " FROM rows r WHERE ($2::uuid IS NULL OR r.teacher_id=$2) AND ($3::uuid IS NULL OR r.dormitory_id=$3) AND ($4::text IS NULL OR r.status=$4) AND ($5::text IS NULL OR r.source=$5) AND ($6::text IS NULL OR r.date_key>=$6) AND ($7::text IS NULL OR r.date_key<=$7)";

        let total: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "{source} SELECT count(*) {filter}"
        )))
        .bind(actor)
        .bind(effective_teacher_filter)
        .bind(q.dormitory_id)
        .bind(&q.status)
        .bind(&q.source)
        .bind(&q.from)
        .bind(&q.to)
        .fetch_one(&mut *tx)
        .await
        .map_err(|_| F::Unavailable)?;

        let rows: Vec<serde_json::Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
            "{source} SELECT json_build_object('id',r.id,'teacherId',r.teacher_id,'teacherName',r.teacher_name,'scheduleId',r.schedule_id,'classId',r.class_id,'className',r.class_name,'dormitoryId',r.dormitory_id,'dormitoryName',r.dormitory_name,'subjectName',r.subject_name,'slotNumber',r.slot_number,'dateKey',r.date_key,'status',r.status,'sourceStatus',r.source_status,'source',r.source,'roleInSession',r.role_in_session,'filledByMode',r.filled_by_mode,'revision',r.revision,'legacyAbsentDisclaimer',r.legacy_absent_disclaimer) {filter} ORDER BY r.date_key DESC, r.slot_number ASC, r.teacher_name ASC, r.id ASC LIMIT $8 OFFSET $9"
        )))
        .bind(actor)
        .bind(effective_teacher_filter)
        .bind(q.dormitory_id)
        .bind(&q.status)
        .bind(&q.source)
        .bind(&q.from)
        .bind(&q.to)
        .bind(limit)
        .bind(offset)
        .fetch_all(&mut *tx)
        .await
        .map_err(|_| F::Unavailable)?;

        sqlx::query("INSERT INTO academic_attendance_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'attendance.teacher_list','success')")
            .bind(Uuid::new_v4())
            .bind(actor)
            .bind(request)
            .execute(&mut *tx)
            .await
            .map_err(|_| F::Unavailable)?;
        tx.commit().await.map_err(|_| F::Unavailable)?;
        Ok((rows, total))
    }
    async fn teacher_correct(
        &self,
        c: super::application::Context<'_>,
        record: Uuid,
        input: &super::application::CorrectionInput,
    ) -> Result<(), super::application::SubmitFailure> {
        use super::application::SubmitFailure as F;
        let mut tx = self.pool.begin().await.map_err(|_| F::Unavailable)?;
        for lock in ["sigap-access-admin-v1", "sigap-attendance-write-v1"] {
            sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))")
                .bind(lock)
                .execute(&mut *tx)
                .await
                .map_err(|_| F::Unavailable)?;
        }
        sqlx::query(
            "SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE",
        )
        .bind(c.actor)
        .bind(c.session)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|_| F::Unavailable)?;
        let permitted: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions ss ON ss.user_id=u.id WHERE u.id=$1 AND u.enabled AND ss.token_hash=$2 AND ss.csrf_hash=$3 AND ss.revoked_at IS NULL AND ss.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions a ON a.id=p.permission_id WHERE a.resource='attendance' AND a.action='correct'))",
        )
        .bind(c.actor)
        .bind(c.session)
        .bind(c.csrf)
        .fetch_one(&mut *tx)
        .await
        .map_err(|_| F::Unavailable)?;
        if !permitted {
            tx.rollback().await.map_err(|_| F::Unavailable)?;
            self.denied(c.actor, c.request, "attendance.teacher_correct")
                .await?;
            return Err(F::Forbidden);
        }
        let current: Option<(String, i32)> = sqlx::query_as(
            "SELECT ts.status, ts.revision FROM academic_attendance_teacher_statuses ts JOIN academic_attendance_sessions a ON a.id=ts.session_id JOIN academic_classes c ON c.id=a.class_id WHERE ts.id=$2 AND c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) FOR UPDATE OF ts",
        )
        .bind(c.actor)
        .bind(record)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|_| F::Unavailable)?;
        let (old_status, revision, is_legacy) = if let Some((status, revision)) = current {
            (status, revision, false)
        } else {
            let legacy: Option<(String, i32)> = sqlx::query_as(
                "SELECT r.status, r.revision FROM academic_legacy_teacher_attendance_records r JOIN academic_schedule_versions v ON v.id=r.schedule_id JOIN academic_classes c ON c.id=v.class_id WHERE r.id=$2 AND c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) FOR UPDATE OF r",
            )
            .bind(c.actor)
            .bind(record)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|_| F::Unavailable)?;
            let Some((status, revision)) = legacy else {
                tx.rollback().await.map_err(|_| F::Unavailable)?;
                self.denied(c.actor, c.request, "attendance.teacher_correct")
                    .await?;
                return Err(F::NotFound);
            };
            (status, revision, true)
        };
        if revision != input.expected_revision {
            tx.rollback().await.map_err(|_| F::Unavailable)?;
            self.denied(c.actor, c.request, "attendance.teacher_correct")
                .await?;
            return Err(F::Conflict);
        }
        if is_legacy {
            sqlx::query("UPDATE academic_legacy_teacher_attendance_records SET status=$2,revision=revision+1 WHERE id=$1")
                .bind(record)
                .bind(&input.status)
                .execute(&mut *tx)
                .await
                .map_err(|_| F::Unavailable)?;
            sqlx::query("INSERT INTO academic_legacy_teacher_attendance_corrections(id,record_id,actor_id,old_status,new_status,reason) VALUES($1,$2,$3,$4,$5,$6)")
                .bind(Uuid::new_v4())
                .bind(record)
                .bind(c.actor)
                .bind(&old_status)
                .bind(&input.status)
                .bind(input.reason.trim())
                .execute(&mut *tx)
                .await
                .map_err(|_| F::Unavailable)?;
        } else {
            sqlx::query("UPDATE academic_attendance_teacher_statuses SET status=$2,revision=revision+1 WHERE id=$1")
                .bind(record)
                .bind(&input.status)
                .execute(&mut *tx)
                .await
                .map_err(|_| F::Unavailable)?;
            sqlx::query("INSERT INTO academic_teacher_attendance_corrections(id,record_id,actor_id,old_status,new_status,reason) VALUES($1,$2,$3,$4,$5,$6)")
                .bind(Uuid::new_v4())
                .bind(record)
                .bind(c.actor)
                .bind(&old_status)
                .bind(&input.status)
                .bind(input.reason.trim())
                .execute(&mut *tx)
                .await
                .map_err(|_| F::Unavailable)?;
        }
        sqlx::query("INSERT INTO academic_attendance_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'attendance.teacher_correct','success',$4)")
            .bind(Uuid::new_v4())
            .bind(c.actor)
            .bind(c.request)
            .bind(record)
            .execute(&mut *tx)
            .await
            .map_err(|_| F::Unavailable)?;
        tx.commit().await.map_err(|_| F::Unavailable)?;
        Ok(())
    }
}

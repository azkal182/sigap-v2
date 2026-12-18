use super::application::ValidatedQuery;
use serde_json::Value;
use sqlx::{PgPool, Row};
use uuid::Uuid;

// Authorization is repeated inside the data query to avoid relying on a stale role or scope.
const SCOPE: &str = "u.enabled AND NOT EXISTS (SELECT 1 FROM academic_migration_excluded_students excluded WHERE excluded.student_id=s.id) AND EXISTS (SELECT 1 FROM access_permissions p WHERE p.resource='student' AND p.action='view' AND COALESCE((SELECT o.allow FROM access_user_overrides o WHERE o.user_id=u.id AND o.permission_id=p.id), EXISTS(SELECT 1 FROM access_role_permissions rp WHERE rp.role_id=u.role_id AND rp.permission_id=p.id))) AND EXISTS (SELECT 1 FROM access_user_groups g WHERE g.user_id=u.id AND g.group_scope=s.group_scope) AND (s.dormitory_id IN (SELECT dormitory_id FROM access_effective_dormitories(u.id)) OR (s.dormitory_id IS NULL AND u.all_dormitories) OR (s.status <> 'ACTIVE' AND s.dormitory_id IS NULL AND (EXISTS (SELECT 1 FROM academic_dormitories last_d WHERE last_d.id=s.last_dormitory_id AND last_d.group_scope=s.group_scope AND last_d.id IN (SELECT dormitory_id FROM access_effective_dormitories(u.id))) OR (s.last_dormitory_id IS NULL AND EXISTS (SELECT 1 FROM academic_student_dormitory_history h JOIN academic_dormitories hd ON hd.id=h.dormitory_id AND hd.group_scope=s.group_scope WHERE h.student_id=s.id AND h.dormitory_id IN (SELECT dormitory_id FROM access_effective_dormitories(u.id)) AND NOT EXISTS (SELECT 1 FROM academic_student_dormitory_history other WHERE other.student_id=s.id AND (other.start_at>h.start_at OR (other.start_at=h.start_at AND other.dormitory_id<>h.dormitory_id))))))))";
const SELECT_STUDENT: &str = "json_build_object('id',s.id,'nis',s.nis,'externalMemberId',s.external_member_id,'name',s.name,'groupScope',s.group_scope,'status',s.status,'dormitory',CASE WHEN d.id IS NULL THEN NULL ELSE json_build_object('id',d.id,'name',d.name) END,'class',CASE WHEN c.id IS NULL THEN NULL ELSE json_build_object('id',c.id,'name',c.name,'track',json_build_object('id',t.id,'name',t.name)) END)";

pub async fn audit(
    pool: &PgPool,
    actor: Option<Uuid>,
    request: Uuid,
    action: &str,
    outcome: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT INTO access_audit_events(id,actor_id,request_id,action,outcome) VALUES ($1,$2,$3,$4,$5)")
        .bind(Uuid::new_v4()).bind(actor).bind(request).bind(action).bind(outcome).execute(pool).await?;
    Ok(())
}
pub async fn list(
    pool: &PgPool,
    user: Uuid,
    q: &ValidatedQuery,
) -> Result<(Vec<Value>, i64), sqlx::Error> {
    let filter = format!(
        " FROM academic_students s JOIN identity_users u ON u.id=$1 LEFT JOIN academic_dormitories d ON d.id=s.dormitory_id LEFT JOIN academic_classes c ON c.id=s.class_id LEFT JOIN academic_tracks t ON t.id=c.track_id WHERE {SCOPE} AND ($2::uuid IS NULL OR s.dormitory_id=$2) AND ($4::text IS NULL OR s.status=$4) AND ($3='' OR position(lower($3) in lower(s.name))>0 OR position(lower($3) in lower(s.nis))>0 OR position(lower($3) in lower(COALESCE(s.external_member_id,'')))>0)"
    );
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        .execute(&mut *tx)
        .await?;
    let total: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT count(*){filter}")))
        .bind(user)
        .bind(q.dormitory_id)
        .bind(&q.search)
        .bind(&q.status)
        .fetch_one(&mut *tx)
        .await?;
    let rows = sqlx::query(sqlx::AssertSqlSafe(format!(
        "SELECT {SELECT_STUDENT} AS student{filter} ORDER BY s.name, s.id LIMIT $5 OFFSET $6"
    )))
    .bind(user)
    .bind(q.dormitory_id)
    .bind(&q.search)
    .bind(&q.status)
    .bind(q.limit)
    .bind(q.offset)
    .fetch_all(&mut *tx)
    .await?;
    let values = rows
        .iter()
        .map(|r| r.try_get("student"))
        .collect::<Result<Vec<Value>, _>>()?;
    tx.commit().await?;
    Ok((values, total))
}
pub async fn detail(
    pool: &PgPool,
    user: Uuid,
    student: Uuid,
) -> Result<Option<Value>, sqlx::Error> {
    let query = format!(
        "SELECT {SELECT_STUDENT} AS student FROM academic_students s JOIN identity_users u ON u.id=$1 LEFT JOIN academic_dormitories d ON d.id=s.dormitory_id LEFT JOIN academic_classes c ON c.id=s.class_id LEFT JOIN academic_tracks t ON t.id=c.track_id WHERE {SCOPE} AND s.id=$2"
    );
    sqlx::query(sqlx::AssertSqlSafe(query))
        .bind(user)
        .bind(student)
        .fetch_optional(pool)
        .await?
        .map(|r| r.try_get("student"))
        .transpose()
}

pub async fn history(
    pool: &PgPool,
    user: Uuid,
    student: Uuid,
    q: &ValidatedQuery,
) -> Result<(Vec<Value>, i64), sqlx::Error> {
    // Historical records have their own dormitory restriction; an unknown or
    // changed class snapshot is only shown to actors with explicitly full scope.
    let events = format!(
        r#"WITH visible_student AS (
        SELECT s.id, s.group_scope FROM academic_students s JOIN identity_users u ON u.id=$1 WHERE s.id=$2 AND {SCOPE}
    ), events AS (
      SELECT h.id,h.start_at,json_build_object('id',h.id,'kind','class','startAt',to_char(h.start_at,'YYYY-MM-DD"T"HH24:MI:SS.US'),'endAt',CASE WHEN h.end_at IS NULL THEN NULL ELSE to_char(h.end_at,'YYYY-MM-DD"T"HH24:MI:SS.US') END,'timeBasis',h.time_basis,'endTimeBasis',h.end_time_basis,'status',h.status,'classId',h.class_id,'dormitoryId',c.dormitory_id,'className',h.class_name_snapshot,'teacherName',h.teacher_name_snapshot,'dormitoryName',h.dormitory_name_snapshot,'trackName',h.track_name_snapshot,'score',h.score) AS item
      FROM academic_student_class_history h JOIN visible_student s ON s.id=h.student_id JOIN academic_classes c ON c.id=h.class_id JOIN academic_dormitories d ON d.id=c.dormitory_id JOIN identity_users actor ON actor.id=$1
      WHERE d.group_scope=s.group_scope AND d.id IN (SELECT dormitory_id FROM access_effective_dormitories($1)) AND ((h.dormitory_name_snapshot IS NOT NULL AND h.dormitory_name_snapshot=d.name) OR (actor.all_dormitories AND (SELECT count(*) FROM access_user_groups WHERE user_id=$1)=2))
      UNION ALL
      SELECT h.id,h.start_at,json_build_object('id',h.id,'kind','dormitory','startAt',to_char(h.start_at,'YYYY-MM-DD"T"HH24:MI:SS.US'),'endAt',CASE WHEN h.end_at IS NULL THEN NULL ELSE to_char(h.end_at,'YYYY-MM-DD"T"HH24:MI:SS.US') END,'timeBasis',h.time_basis,'endTimeBasis',h.end_time_basis,'status',h.status,'classId',NULL,'dormitoryId',h.dormitory_id,'className',NULL,'teacherName',NULL,'dormitoryName',h.dormitory_name_snapshot,'trackName',NULL,'score',NULL) AS item
      FROM academic_student_dormitory_history h JOIN visible_student s ON s.id=h.student_id JOIN academic_dormitories d ON d.id=h.dormitory_id WHERE d.group_scope=s.group_scope AND d.id IN (SELECT dormitory_id FROM access_effective_dormitories($1))
      UNION ALL
      SELECT e.id,e.event_date::timestamp,json_build_object('id',e.id,'kind','lifecycle','startAt',to_char(e.event_date,'YYYY-MM-DD') || 'T00:00:00','endAt',NULL,'timeBasis','ASIA_JAKARTA','endTimeBasis',NULL,'status',e.event_type,'classId',NULL,'dormitoryId',e.dormitory_id,'className',NULL,'teacherName',NULL,'dormitoryName',NULL,'trackName',NULL,'score',NULL,'reason',e.reason,'notes',e.notes) AS item
      FROM academic_student_lifecycle_events e JOIN visible_student s ON s.id=e.student_id JOIN identity_users actor ON actor.id=$1 WHERE (e.dormitory_id IN (SELECT dormitory_id FROM access_effective_dormitories($1)) OR (e.dormitory_id IS NULL AND actor.all_dormitories))
      UNION ALL
      SELECT e.student_id,e.exit_at,json_build_object('id',e.student_id,'kind','legacyExit','startAt',CASE WHEN e.exit_at IS NULL THEN NULL ELSE to_char(e.exit_at,'YYYY-MM-DD"T"HH24:MI:SS.US') END,'endAt',NULL,'timeBasis','LEGACY_UNKNOWN','endTimeBasis',NULL,'status','LEGACY_EXIT','classId',NULL,'dormitoryId',NULL,'className',NULL,'teacherName',NULL,'dormitoryName',NULL,'trackName',NULL,'score',NULL,'reason',e.exit_reason,'notes',e.exit_notes) AS item
      FROM academic_legacy_student_exit e JOIN visible_student s ON s.id=e.student_id JOIN identity_users actor ON actor.id=$1 WHERE actor.all_dormitories AND (SELECT count(*) FROM access_user_groups WHERE user_id=$1)=2
    )"#
    );
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        .execute(&mut *tx)
        .await?;
    let total: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "{events} SELECT count(*) FROM events"
    )))
    .bind(user)
    .bind(student)
    .fetch_one(&mut *tx)
    .await?;
    let rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "{events} SELECT item FROM events ORDER BY start_at DESC NULLS LAST,id DESC LIMIT $3 OFFSET $4"
    )))
    .bind(user)
    .bind(student)
    .bind(q.limit)
    .bind(q.offset)
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok((rows, total))
}

pub async fn attendance_history(
    pool: &PgPool,
    user: Uuid,
    student: Uuid,
    q: &ValidatedQuery,
) -> Result<(Vec<Value>, i64), sqlx::Error> {
    let events = format!(
        r#"WITH events AS (
      SELECT a.id,a.source_date_key AS date_key,json_build_object(
        'id',a.id,'scheduleId',v.id,'classId',c.id,'className',c.name,
        'dormitoryId',d.id,'dormitoryName',d.name,'subjectName',subject.name,
        'slotNumber',sl.slot_number,'dateKey',a.source_date_key,'status',a.status,
        'autoFromPermit',a.auto_from_permit,'revision',a.revision,
        'sourceStatus',(SELECT p.source_values->>'status' FROM academic_legacy_attendance_import_snapshots p WHERE p.source_type='student_attendance' AND p.legacy_id=a.legacy_id),
        'needsReconciliation',EXISTS(SELECT 1 FROM academic_legacy_attendance_records other
          JOIN academic_schedule_versions ov ON ov.id=other.schedule_id
          JOIN academic_schedule_slots os ON os.id=ov.slot_id
          WHERE other.id<>a.id AND other.student_id=a.student_id AND other.source_date_key=a.source_date_key
            AND ov.class_id=v.class_id AND os.slot_number=sl.slot_number)) AS item
      FROM academic_legacy_attendance_records a
      JOIN academic_students s ON s.id=a.student_id JOIN identity_users u ON u.id=$1
      JOIN academic_schedule_versions v ON v.id=a.schedule_id JOIN academic_classes c ON c.id=v.class_id
      JOIN academic_dormitories d ON d.id=c.dormitory_id JOIN academic_schedule_slots sl ON sl.id=v.slot_id
      JOIN academic_subjects subject ON subject.id=v.subject_id
      WHERE s.id=$2 AND {SCOPE} AND d.group_scope=s.group_scope
        AND d.id IN (SELECT dormitory_id FROM access_effective_dormitories(u.id))
      UNION ALL
      SELECT r.id,to_char(a.attendance_date,'YYYY-MM-DD') AS date_key,json_build_object(
        'id',r.id,'scheduleId',v.id,'classId',c.id,'className',c.name,
        'dormitoryId',d.id,'dormitoryName',d.name,'subjectName',subject.name,
        'slotNumber',a.slot_number,'dateKey',to_char(a.attendance_date,'YYYY-MM-DD'),'status',r.status,
        'autoFromPermit',false,'revision',r.revision,'sourceStatus',NULL,'needsReconciliation',false) AS item
      FROM academic_attendance_records r JOIN academic_attendance_sessions a ON a.id=r.session_id
      JOIN academic_students s ON s.id=r.student_id JOIN identity_users u ON u.id=$1
      JOIN academic_schedule_versions v ON v.id=a.schedule_id JOIN academic_classes c ON c.id=a.class_id
      JOIN academic_dormitories d ON d.id=c.dormitory_id JOIN academic_subjects subject ON subject.id=v.subject_id
      WHERE s.id=$2 AND {SCOPE} AND d.group_scope=s.group_scope
        AND d.id IN (SELECT dormitory_id FROM access_effective_dormitories(u.id))
    )"#
    );
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY")
        .execute(&mut *tx)
        .await?;
    let total: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "{events} SELECT count(*) FROM events"
    )))
    .bind(user)
    .bind(student)
    .fetch_one(&mut *tx)
    .await?;
    let rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "{events} SELECT item FROM events ORDER BY date_key DESC,id LIMIT $3 OFFSET $4"
    )))
    .bind(user)
    .bind(student)
    .bind(q.limit)
    .bind(q.offset)
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok((rows, total))
}

pub async fn member_search_groups(
    pool: &PgPool,
    user: Uuid,
    session_hash: &[u8],
    csrf_hash: &[u8],
    request: Uuid,
) -> Result<Option<Vec<String>>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    // Match access administration's lock order before exposing external identity data.
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
        .execute(&mut *tx)
        .await?;
    sqlx::query("SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE")
        .bind(user)
        .bind(session_hash)
        .fetch_optional(&mut *tx)
        .await?;
    let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_sessions s JOIN identity_users u ON u.id=s.user_id WHERE u.id=$1 AND u.enabled AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>now() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions ap ON ap.id=p.permission_id WHERE ap.resource='student' AND ap.action='add'))").bind(user).bind(session_hash).bind(csrf_hash).fetch_one(&mut *tx).await?;
    if !allowed {
        tx.rollback().await?;
        return Ok(None);
    }
    let groups: Vec<String> = sqlx::query_scalar(
        "SELECT group_scope FROM access_user_groups WHERE user_id=$1 ORDER BY group_scope",
    )
    .bind(user)
    .fetch_all(&mut *tx)
    .await?;
    sqlx::query("INSERT INTO access_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'student.member_search','allowed')").bind(Uuid::new_v4()).bind(user).bind(request).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(Some(groups))
}

pub async fn create_student(
    pool: &PgPool,
    c: super::application::CreateStudent<'_>,
) -> Result<Option<Uuid>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
        .execute(&mut *tx)
        .await?;
    sqlx::query("SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE")
        .bind(c.actor)
        .bind(c.session_hash)
        .fetch_optional(&mut *tx)
        .await?;
    let dorm:Option<String>=sqlx::query_scalar("SELECT d.name FROM academic_dormitories d JOIN identity_users u ON u.id=$1 WHERE d.id=$4 AND d.group_scope=$5 AND u.enabled AND EXISTS(SELECT 1 FROM identity_sessions s WHERE s.user_id=u.id AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>now()) AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions ap ON ap.id=p.permission_id WHERE ap.resource='student' AND ap.action='add') AND EXISTS(SELECT 1 FROM access_user_groups g WHERE g.user_id=u.id AND g.group_scope=$5) AND d.id IN (SELECT dormitory_id FROM access_effective_dormitories(u.id)) FOR SHARE OF d").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).bind(c.dormitory_id).bind(c.group).fetch_optional(&mut *tx).await?;
    let Some(dorm_name) = dorm else {
        tx.rollback().await?;
        return Ok(None);
    };
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO academic_students(id,nis,external_member_id,name,group_scope,status,dormitory_id) VALUES($1,$2,$3,$4,$5,'ACTIVE',$6)").bind(id).bind(c.nis).bind(c.member_id).bind(c.name).bind(c.group).bind(c.dormitory_id).execute(&mut *tx).await?;
    sqlx::query("INSERT INTO academic_student_dormitory_history(id,student_id,dormitory_id,start_at,status,dormitory_name_snapshot,time_basis) VALUES($1,$2,$3,now() AT TIME ZONE 'Asia/Jakarta','ACTIVE',$4,'ASIA_JAKARTA')").bind(Uuid::new_v4()).bind(id).bind(c.dormitory_id).bind(dorm_name).execute(&mut *tx).await?;
    sqlx::query("INSERT INTO student_mutation_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'student.create','success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(id).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(Some(id))
}

pub async fn exit_student(
    pool: &PgPool,
    c: super::application::ExitStudent<'_>,
) -> Result<super::application::MutationOutcome, sqlx::Error> {
    use super::application::MutationOutcome;
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
        .execute(&mut *tx)
        .await?;
    sqlx::query("SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE")
        .bind(c.actor)
        .bind(c.session_hash)
        .fetch_optional(&mut *tx)
        .await?;
    let edit_scope = SCOPE.replace("p.action='view'", "p.action='edit'");
    let query = format!(
        "SELECT s.status,s.dormitory_id FROM academic_students s JOIN identity_users u ON u.id=$1 WHERE s.id=$4 AND {edit_scope} AND EXISTS(SELECT 1 FROM identity_sessions ss WHERE ss.user_id=u.id AND ss.token_hash=$2 AND ss.csrf_hash=$3 AND ss.revoked_at IS NULL AND ss.expires_at>now()) FOR UPDATE OF s"
    );
    let Some(row) = sqlx::query(sqlx::AssertSqlSafe(query))
        .bind(c.actor)
        .bind(c.session_hash)
        .bind(c.csrf_hash)
        .bind(c.student)
        .fetch_optional(&mut *tx)
        .await?
    else {
        tx.rollback().await?;
        return Ok(MutationOutcome::NotFound);
    };
    let status: String = row.try_get("status")?;
    let dormitory: Option<Uuid> = row.try_get("dormitory_id")?;
    if status != "ACTIVE" {
        tx.rollback().await?;
        return Ok(MutationOutcome::Conflict);
    }
    let inconsistent:bool=sqlx::query_scalar("SELECT (SELECT count(*) FROM academic_student_class_history WHERE student_id=$1 AND status='STUDYING')>1 OR (SELECT count(*) FROM academic_student_dormitory_history WHERE student_id=$1 AND status='ACTIVE')>1 OR EXISTS(SELECT 1 FROM academic_student_class_history WHERE student_id=$1 AND status='STUDYING' AND (end_at IS NOT NULL OR start_at::date>$2::text::date)) OR EXISTS(SELECT 1 FROM academic_student_dormitory_history WHERE student_id=$1 AND status='ACTIVE' AND (end_at IS NOT NULL OR start_at::date>$2::text::date))").bind(c.student).bind(c.exit_date).fetch_one(&mut *tx).await?;
    if inconsistent {
        tx.rollback().await?;
        return Ok(MutationOutcome::Conflict);
    }
    let next = match c.exit_type {
        "GRADUATED" => "GRADUATED",
        "TRANSFERRED" => "TRANSFERRED",
        _ => "INACTIVE",
    };
    let history_status = if c.exit_type == "GRADUATED" {
        "GRADUATED"
    } else {
        "TRANSFERRED"
    };
    sqlx::query("UPDATE academic_student_class_history SET end_at=$2::text::date::timestamp,end_time_basis='ASIA_JAKARTA',status=$3 WHERE student_id=$1 AND status='STUDYING'").bind(c.student).bind(c.exit_date).bind(history_status).execute(&mut *tx).await?;
    sqlx::query("UPDATE academic_student_dormitory_history SET end_at=$2::text::date::timestamp,end_time_basis='ASIA_JAKARTA',status=$3 WHERE student_id=$1 AND status='ACTIVE'").bind(c.student).bind(c.exit_date).bind(history_status).execute(&mut *tx).await?;
    sqlx::query("UPDATE academic_students SET status=$2,last_dormitory_id=dormitory_id,dormitory_id=NULL,class_id=NULL WHERE id=$1").bind(c.student).bind(next).execute(&mut *tx).await?;
    sqlx::query("INSERT INTO academic_student_lifecycle_events(id,student_id,actor_id,event_type,event_date,previous_status,new_status,dormitory_id,reason,notes) VALUES($1,$2,$3,$4,$5::text::date,$6,$7,$8,$9,$10)").bind(Uuid::new_v4()).bind(c.student).bind(c.actor).bind(c.exit_type).bind(c.exit_date).bind(status).bind(next).bind(dormitory).bind(c.reason).bind(c.notes).execute(&mut *tx).await?;
    sqlx::query("INSERT INTO student_mutation_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'student.exit','success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(c.student).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(MutationOutcome::Updated)
}

pub async fn reactivate_student(
    pool: &PgPool,
    c: super::application::ReactivateStudent<'_>,
) -> Result<super::application::MutationOutcome, sqlx::Error> {
    use super::application::MutationOutcome;
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
        .execute(&mut *tx)
        .await?;
    sqlx::query("SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE")
        .bind(c.actor)
        .bind(c.session_hash)
        .fetch_optional(&mut *tx)
        .await?;
    let edit_scope = SCOPE.replace("p.action='view'", "p.action='edit'");
    let query = format!(
        "SELECT s.status,s.group_scope,s.dormitory_id,s.class_id FROM academic_students s JOIN identity_users u ON u.id=$1 WHERE s.id=$4 AND {edit_scope} AND EXISTS(SELECT 1 FROM identity_sessions ss WHERE ss.user_id=u.id AND ss.token_hash=$2 AND ss.csrf_hash=$3 AND ss.revoked_at IS NULL AND ss.expires_at>now()) FOR UPDATE OF s"
    );
    let Some(row) = sqlx::query(sqlx::AssertSqlSafe(query))
        .bind(c.actor)
        .bind(c.session_hash)
        .bind(c.csrf_hash)
        .bind(c.student)
        .fetch_optional(&mut *tx)
        .await?
    else {
        tx.rollback().await?;
        return Ok(MutationOutcome::NotFound);
    };
    let status: String = row.try_get("status")?;
    let group: String = row.try_get("group_scope")?;
    let current_dormitory: Option<Uuid> = row.try_get("dormitory_id")?;
    let current_class: Option<Uuid> = row.try_get("class_id")?;
    if (c.assign
        && (status != "ACTIVE"
            || current_class.is_some()
            || current_dormitory.is_some_and(|d| d != c.dormitory)))
        || (!c.assign && status == "ACTIVE")
    {
        tx.rollback().await?;
        return Ok(MutationOutcome::Conflict);
    }
    let placement=sqlx::query("SELECT d.name AS dorm_name,c.name AS class_name,t.name AS track_name FROM academic_dormitories d JOIN academic_classes c ON c.dormitory_id=d.id JOIN academic_tracks t ON t.id=c.track_id WHERE d.id=$1 AND c.id=$2 AND c.active IS TRUE AND d.group_scope=$3 AND d.id IN (SELECT dormitory_id FROM access_effective_dormitories($4)) FOR SHARE OF d,c,t").bind(c.dormitory).bind(c.class_id).bind(&group).bind(c.actor).fetch_optional(&mut *tx).await?;
    let Some(placement) = placement else {
        tx.rollback().await?;
        return Ok(MutationOutcome::NotFound);
    };
    let invalid:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM academic_student_class_history WHERE student_id=$1 AND (status='STUDYING' OR start_at::date>$2::text::date OR end_at::date>$2::text::date)) OR EXISTS(SELECT 1 FROM academic_student_dormitory_history WHERE student_id=$1 AND (start_at::date>$2::text::date OR end_at::date>$2::text::date OR (status='ACTIVE' AND (NOT $3 OR dormitory_id<>$4 OR end_at IS NOT NULL)))) OR (SELECT count(*) FROM academic_student_dormitory_history WHERE student_id=$1 AND status='ACTIVE')>1").bind(c.student).bind(c.date).bind(c.assign && current_dormitory.is_some()).bind(c.dormitory).fetch_one(&mut *tx).await?;
    if invalid {
        tx.rollback().await?;
        return Ok(MutationOutcome::Conflict);
    }
    let dorm_name: String = placement.try_get("dorm_name")?;
    let class_name: String = placement.try_get("class_name")?;
    let track_name: String = placement.try_get("track_name")?;
    sqlx::query("UPDATE academic_students SET status='ACTIVE',dormitory_id=$2,class_id=$3,last_dormitory_id=NULL WHERE id=$1").bind(c.student).bind(c.dormitory).bind(c.class_id).execute(&mut *tx).await?;
    sqlx::query("INSERT INTO academic_student_dormitory_history(id,student_id,dormitory_id,start_at,status,dormitory_name_snapshot,time_basis) SELECT $1,$2,$3,$4::text::date::timestamp,'ACTIVE',$5,'ASIA_JAKARTA' WHERE NOT EXISTS (SELECT 1 FROM academic_student_dormitory_history WHERE student_id=$2 AND status='ACTIVE')").bind(Uuid::new_v4()).bind(c.student).bind(c.dormitory).bind(c.date).bind(&dorm_name).execute(&mut *tx).await?;
    sqlx::query("INSERT INTO academic_student_class_history(id,student_id,class_id,start_at,status,class_name_snapshot,dormitory_name_snapshot,track_name_snapshot,time_basis) VALUES($1,$2,$3,$4::text::date::timestamp,'STUDYING',$5,$6,$7,'ASIA_JAKARTA')").bind(Uuid::new_v4()).bind(c.student).bind(c.class_id).bind(c.date).bind(class_name).bind(dorm_name).bind(track_name).execute(&mut *tx).await?;
    sqlx::query("INSERT INTO academic_student_lifecycle_events(id,student_id,actor_id,event_type,event_date,previous_status,new_status,dormitory_id,notes) VALUES($1,$2,$3,$8,$4::text::date,$5,'ACTIVE',$6,$7)").bind(Uuid::new_v4()).bind(c.student).bind(c.actor).bind(c.date).bind(status).bind(c.dormitory).bind(c.notes).bind(if c.assign {"PLACED"} else {"REACTIVATED"}).execute(&mut *tx).await?;
    sqlx::query("INSERT INTO student_mutation_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,$5,'success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(c.student).bind(if c.assign {"student.assign"} else {"student.reactivate"}).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(MutationOutcome::Updated)
}

pub async fn placement_options(pool: &PgPool, user: Uuid) -> Result<Option<Value>, sqlx::Error> {
    let row = sqlx::query_scalar::<_, Value>(r#"SELECT json_build_object(
        'dormitories',COALESCE((SELECT json_agg(json_build_object('id',d.id,'name',d.name,'groupScope',d.group_scope) ORDER BY d.name,d.id) FROM academic_dormitories d WHERE d.id IN (SELECT dormitory_id FROM access_effective_dormitories(u.id)) AND EXISTS(SELECT 1 FROM access_user_groups g WHERE g.user_id=u.id AND g.group_scope=d.group_scope)),'[]'::json),
        'classes',COALESCE((SELECT json_agg(json_build_object('id',c.id,'name',c.name,'dormitoryId',c.dormitory_id,'trackId',t.id,'trackName',t.name) ORDER BY c.name,c.id) FROM academic_classes c JOIN academic_dormitories d ON d.id=c.dormitory_id JOIN academic_tracks t ON t.id=c.track_id WHERE c.active IS TRUE AND d.id IN (SELECT dormitory_id FROM access_effective_dormitories(u.id)) AND EXISTS(SELECT 1 FROM access_user_groups g WHERE g.user_id=u.id AND g.group_scope=d.group_scope)),'[]'::json))
        FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) p JOIN access_permissions ap ON ap.id=p.permission_id WHERE ap.resource='student' AND ap.action IN ('add','edit'))"#).bind(user).fetch_optional(pool).await?;
    Ok(row)
}

pub async fn identity_for_edit(
    pool: &PgPool,
    actor: Uuid,
    student: Uuid,
) -> Result<Option<(Option<String>, String)>, sqlx::Error> {
    let edit_scope = SCOPE.replace("p.action='view'", "p.action='edit'");
    let q = format!(
        "SELECT s.external_member_id,s.group_scope FROM academic_students s JOIN identity_users u ON u.id=$1 WHERE s.id=$2 AND {edit_scope}"
    );
    sqlx::query_as(sqlx::AssertSqlSafe(q))
        .bind(actor)
        .bind(student)
        .fetch_optional(pool)
        .await
}
pub async fn refresh_identity(
    pool: &PgPool,
    c: super::application::RefreshIdentity<'_>,
) -> Result<super::application::MutationOutcome, sqlx::Error> {
    use super::application::MutationOutcome;
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
        .execute(&mut *tx)
        .await?;
    sqlx::query("SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE")
        .bind(c.actor)
        .bind(c.session_hash)
        .fetch_optional(&mut *tx)
        .await?;
    let scope = SCOPE.replace("p.action='view'", "p.action='edit'");
    let q = format!(
        "SELECT s.external_member_id,s.group_scope FROM academic_students s JOIN identity_users u ON u.id=$1 WHERE s.id=$4 AND {scope} AND EXISTS(SELECT 1 FROM identity_sessions ss WHERE ss.user_id=u.id AND ss.token_hash=$2 AND ss.csrf_hash=$3 AND ss.revoked_at IS NULL AND ss.expires_at>now()) FOR UPDATE OF s"
    );
    let Some(row) = sqlx::query(sqlx::AssertSqlSafe(q))
        .bind(c.actor)
        .bind(c.session_hash)
        .bind(c.csrf_hash)
        .bind(c.student)
        .fetch_optional(&mut *tx)
        .await?
    else {
        tx.rollback().await?;
        return Ok(MutationOutcome::NotFound);
    };
    let member: Option<String> = row.try_get("external_member_id")?;
    let group: String = row.try_get("group_scope")?;
    if member.as_deref() != Some(c.member_id) || group != c.group {
        tx.rollback().await?;
        return Ok(MutationOutcome::Conflict);
    }
    sqlx::query("UPDATE academic_students SET nis=$2,name=$3 WHERE id=$1")
        .bind(c.student)
        .bind(c.nis)
        .bind(c.name)
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO student_mutation_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'student.refresh_identity','success',$4)").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(c.student).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(MutationOutcome::Updated)
}

pub async fn update_external_member(
    pool: &PgPool,
    c: super::application::UpdateExternalMember<'_>,
) -> Result<super::application::MutationOutcome, sqlx::Error> {
    use super::application::MutationOutcome;
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
        .execute(&mut *tx)
        .await?;
    sqlx::query("SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE")
        .bind(c.actor)
        .bind(c.session_hash)
        .fetch_optional(&mut *tx)
        .await?;
    let scope = SCOPE.replace("p.action='view'", "p.action='edit'");
    let q = format!(
        "SELECT s.id FROM academic_students s JOIN identity_users u ON u.id=$1 WHERE s.id=$4 AND {scope} AND EXISTS(SELECT 1 FROM identity_sessions ss WHERE ss.user_id=u.id AND ss.token_hash=$2 AND ss.csrf_hash=$3 AND ss.revoked_at IS NULL AND ss.expires_at>now()) FOR UPDATE OF s"
    );
    let exists = sqlx::query_scalar::<_, Uuid>(sqlx::AssertSqlSafe(q))
        .bind(c.actor)
        .bind(c.session_hash)
        .bind(c.csrf_hash)
        .bind(c.student)
        .fetch_optional(&mut *tx)
        .await?;
    if exists.is_none() {
        tx.rollback().await?;
        return Ok(MutationOutcome::NotFound);
    }
    sqlx::query("UPDATE academic_students SET external_member_id=$2 WHERE id=$1")
        .bind(c.student)
        .bind(c.member_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO student_mutation_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'student.update_external_member','success',$4)")
        .bind(Uuid::new_v4())
        .bind(c.actor)
        .bind(c.request)
        .bind(c.student)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(MutationOutcome::Updated)
}

#[derive(Clone)]
pub(crate) struct PgRepository {
    pub pool: PgPool,
}
fn repo_error(e: sqlx::Error) -> super::application::RepositoryError {
    match e {
        sqlx::Error::Database(ref d) if d.code().as_deref() == Some("23505") => {
            super::application::RepositoryError::Conflict
        }
        _ => super::application::RepositoryError::Unavailable,
    }
}
impl super::application::Repository for PgRepository {
    async fn permitted(
        &self,
        actor: Uuid,
        action: &str,
    ) -> Result<bool, super::application::RepositoryError> {
        let v = match action {
            "view" => crate::modules::access::can_view_students(&self.pool, actor).await,
            "add" => crate::modules::access::can_add_students(&self.pool, actor).await,
            "edit" => crate::modules::access::can_edit_students(&self.pool, actor).await,
            _ => Ok(false),
        };
        v.map_err(repo_error)
    }
    async fn audit(
        &self,
        a: Option<Uuid>,
        r: Uuid,
        action: &str,
        outcome: &str,
    ) -> Result<(), super::application::RepositoryError> {
        audit(&self.pool, a, r, action, outcome)
            .await
            .map_err(repo_error)
    }
    async fn list(
        &self,
        a: Uuid,
        q: &ValidatedQuery,
    ) -> Result<(Vec<Value>, i64), super::application::RepositoryError> {
        list(&self.pool, a, q).await.map_err(repo_error)
    }
    async fn detail(
        &self,
        a: Uuid,
        s: Uuid,
    ) -> Result<Option<Value>, super::application::RepositoryError> {
        detail(&self.pool, a, s).await.map_err(repo_error)
    }
    async fn history(
        &self,
        a: Uuid,
        s: Uuid,
        q: &ValidatedQuery,
    ) -> Result<(Vec<Value>, i64), super::application::RepositoryError> {
        history(&self.pool, a, s, q).await.map_err(repo_error)
    }
    async fn attendance_history(
        &self,
        a: Uuid,
        s: Uuid,
        q: &ValidatedQuery,
    ) -> Result<(Vec<Value>, i64), super::application::RepositoryError> {
        attendance_history(&self.pool, a, s, q)
            .await
            .map_err(repo_error)
    }
    async fn member_search_groups(
        &self,
        a: Uuid,
        session: &[u8],
        csrf: &[u8],
        r: Uuid,
    ) -> Result<Option<Vec<String>>, super::application::RepositoryError> {
        member_search_groups(&self.pool, a, session, csrf, r)
            .await
            .map_err(repo_error)
    }
    async fn create_student(
        &self,
        c: super::application::CreateStudent<'_>,
    ) -> Result<Option<Uuid>, super::application::RepositoryError> {
        create_student(&self.pool, c).await.map_err(repo_error)
    }
    async fn exit_student(
        &self,
        c: super::application::ExitStudent<'_>,
    ) -> Result<super::application::MutationOutcome, super::application::RepositoryError> {
        exit_student(&self.pool, c).await.map_err(repo_error)
    }
    async fn reactivate_student(
        &self,
        c: super::application::ReactivateStudent<'_>,
    ) -> Result<super::application::MutationOutcome, super::application::RepositoryError> {
        reactivate_student(&self.pool, c).await.map_err(repo_error)
    }
    async fn placement_options(
        &self,
        a: Uuid,
    ) -> Result<Option<Value>, super::application::RepositoryError> {
        placement_options(&self.pool, a).await.map_err(repo_error)
    }
    async fn identity_for_edit(
        &self,
        a: Uuid,
        s: Uuid,
    ) -> Result<Option<(Option<String>, String)>, super::application::RepositoryError> {
        identity_for_edit(&self.pool, a, s)
            .await
            .map_err(repo_error)
    }
    async fn refresh_identity(
        &self,
        c: super::application::RefreshIdentity<'_>,
    ) -> Result<super::application::MutationOutcome, super::application::RepositoryError> {
        refresh_identity(&self.pool, c).await.map_err(repo_error)
    }
    async fn update_external_member(
        &self,
        c: super::application::UpdateExternalMember<'_>,
    ) -> Result<super::application::MutationOutcome, super::application::RepositoryError> {
        update_external_member(&self.pool, c)
            .await
            .map_err(repo_error)
    }
}

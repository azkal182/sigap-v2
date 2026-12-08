use super::application::ValidatedQuery;
use serde_json::Value;
use sqlx::PgPool;
use uuid::Uuid;

const EVENTS: &str = "(SELECT id,occurred_at,actor_id,request_id,'identity'::text AS source,action,outcome,NULL::uuid AS target_id FROM identity_audit_events UNION ALL SELECT id,occurred_at,actor_id,request_id,'student'::text,action,CASE WHEN outcome='allowed' THEN 'success' ELSE outcome END,NULL::uuid FROM access_audit_events UNION ALL SELECT id,occurred_at,actor_id,request_id,'access'::text,action,outcome,target_id FROM access_admin_audit_events UNION ALL SELECT id,occurred_at,actor_id,request_id,'audit'::text,action,outcome,NULL::uuid FROM audit_query_events UNION ALL SELECT id,occurred_at,actor_id,request_id,'student'::text,action,outcome,target_id FROM student_mutation_audit_events UNION ALL SELECT id,occurred_at,actor_id,request_id,'access'::text,action,outcome,target_id FROM academic_structure_audit_events UNION ALL SELECT id,occurred_at,actor_id,request_id,'access'::text,action,outcome,target_id FROM academic_teacher_audit_events UNION ALL SELECT id,occurred_at,actor_id,request_id,'student'::text,action,outcome,target_id FROM academic_attendance_audit_events UNION ALL SELECT id,occurred_at,actor_id,request_id,'audit'::text,action,outcome,target_id FROM shadow_monitoring_audit_events UNION ALL SELECT id,occurred_at,actor_id,request_id,'student'::text,action,outcome,target_id FROM security_gate_audit_events UNION ALL SELECT id,occurred_at,actor_id,request_id,'student'::text,action,outcome,target_id FROM health_visit_audit_events UNION ALL SELECT id,occurred_at,actor_id,request_id,'student'::text,action,outcome,target_id FROM academic_exam_audit_events UNION ALL SELECT id,occurred_at,actor_id,request_id,'student'::text,action,outcome,target_id FROM academic_report_audit_events UNION ALL SELECT id,occurred_at,actor_id,request_id,'access'::text,action,outcome,target_id FROM integration_audit_events UNION ALL SELECT id,occurred_at,actor_id,request_id,'student'::text,action,outcome,target_id FROM leadership_audit_events UNION ALL SELECT id,occurred_at,actor_id,request_id,'student'::text,action,outcome,target_id FROM survey_audit_events)";
const PERMITTED: &str = "EXISTS (SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS (SELECT 1 FROM access_permissions p WHERE p.resource='audit' AND p.action='view' AND p.id IN (SELECT permission_id FROM access_effective_permissions(u.id))) AND (SELECT count(*) FROM access_user_groups g WHERE g.user_id=u.id AND g.group_scope IN ('PUTRA','PUTRI'))=2 AND NOT EXISTS (SELECT 1 FROM academic_dormitories d WHERE d.id NOT IN (SELECT dormitory_id FROM access_effective_dormitories(u.id))))";
const OBJECT: &str = "json_build_object('id',e.id,'occurredAt',to_char(e.occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"'),'actorId',e.actor_id,'requestId',e.request_id,'source',e.source,'action',e.action,'outcome',e.outcome,'targetId',e.target_id)";

pub async fn allowed(pool: &PgPool, actor: Uuid) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar::<_, bool>(sqlx::AssertSqlSafe(format!("SELECT {PERMITTED}")))
        .bind(actor)
        .fetch_one(pool)
        .await
}
pub async fn audit(
    pool: &PgPool,
    actor: Option<Uuid>,
    request: Uuid,
    action: &str,
    outcome: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT INTO audit_query_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,$4,$5)").bind(Uuid::new_v4()).bind(actor).bind(request).bind(action).bind(outcome).execute(pool).await?;
    Ok(())
}
pub async fn list(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    q: &ValidatedQuery,
) -> Result<Option<(Vec<Value>, i64)>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    let allowed: bool = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT {PERMITTED}")))
        .bind(actor)
        .fetch_one(&mut *tx)
        .await?;
    if !allowed {
        return Ok(None);
    }
    let filter = format!(
        " FROM {EVENTS} e WHERE $1::uuid IS NOT NULL AND ($2::uuid IS NULL OR e.actor_id=$2) AND ($3::uuid IS NULL OR e.target_id=$3) AND ($4::text IS NULL OR e.action=$4) AND ($5::text IS NULL OR e.outcome=$5) AND ($6::text IS NULL OR e.occurred_at >= ($6::date::timestamp AT TIME ZONE 'Asia/Jakarta')) AND ($7::text IS NULL OR e.occurred_at < (($7::date+1)::timestamp AT TIME ZONE 'Asia/Jakarta'))"
    );
    let total: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT count(*) {filter}")))
        .bind(actor)
        .bind(q.actor_id)
        .bind(q.target_id)
        .bind(&q.action)
        .bind(&q.outcome)
        .bind(&q.from)
        .bind(&q.to)
        .fetch_one(&mut *tx)
        .await?;
    let rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {OBJECT} {filter} ORDER BY e.occurred_at DESC,e.id DESC LIMIT $8 OFFSET $9"
    )))
    .bind(actor)
    .bind(q.actor_id)
    .bind(q.target_id)
    .bind(&q.action)
    .bind(&q.outcome)
    .bind(&q.from)
    .bind(&q.to)
    .bind(q.limit)
    .bind(q.offset)
    .fetch_all(&mut *tx)
    .await?;
    sqlx::query("INSERT INTO audit_query_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'audit.list','success')").bind(Uuid::new_v4()).bind(actor).bind(request).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(Some((rows, total)))
}
pub async fn detail(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    event: Uuid,
) -> Result<Option<Option<Value>>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    let allowed: bool = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT {PERMITTED}")))
        .bind(actor)
        .fetch_one(&mut *tx)
        .await?;
    if !allowed {
        return Ok(None);
    }
    let row: Option<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {OBJECT} FROM {EVENTS} e WHERE e.id=$1 LIMIT 1"
    )))
    .bind(event)
    .fetch_optional(&mut *tx)
    .await?;
    sqlx::query("INSERT INTO audit_query_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'audit.detail',$4)").bind(Uuid::new_v4()).bind(actor).bind(request).bind(if row.is_some(){"success"}else{"denied"}).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(Some(row))
}

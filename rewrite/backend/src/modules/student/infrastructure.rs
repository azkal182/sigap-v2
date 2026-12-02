use super::application::ValidatedQuery;
use serde_json::Value;
use sqlx::{PgPool, Row};
use uuid::Uuid;

// Authorization is repeated inside the data query to avoid relying on a stale role or scope.
const SCOPE: &str = "u.enabled AND EXISTS (SELECT 1 FROM access_permissions p WHERE p.resource='student' AND p.action='view' AND COALESCE((SELECT o.allow FROM access_user_overrides o WHERE o.user_id=u.id AND o.permission_id=p.id), EXISTS(SELECT 1 FROM access_role_permissions rp WHERE rp.role_id=u.role_id AND rp.permission_id=p.id))) AND EXISTS (SELECT 1 FROM access_user_groups g WHERE g.user_id=u.id AND g.group_scope=s.group_scope) AND (EXISTS (SELECT 1 FROM access_user_dormitories ud WHERE ud.user_id=u.id AND ud.dormitory_id=s.dormitory_id) OR EXISTS (SELECT 1 FROM access_role_dormitories rd WHERE rd.role_id=u.role_id AND rd.dormitory_id=s.dormitory_id))";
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

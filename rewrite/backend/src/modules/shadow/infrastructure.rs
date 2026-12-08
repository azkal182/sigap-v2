use super::{application::ValidatedEventsQuery, domain};
use serde_json::{Value, json};
use sqlx::{PgPool, Row};
use uuid::Uuid;

const PERMITTED: &str = "EXISTS (SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS (SELECT 1 FROM access_permissions p WHERE p.resource='shadow' AND p.action='monitor' AND p.id IN (SELECT permission_id FROM access_effective_permissions(u.id))) AND (SELECT count(*) FROM access_user_groups g WHERE g.user_id=u.id AND g.group_scope IN ('PUTRA','PUTRI'))=2 AND NOT EXISTS (SELECT 1 FROM academic_dormitories d WHERE d.id NOT IN (SELECT dormitory_id FROM access_effective_dormitories(u.id))))";

const EVENT_OBJECT: &str = "json_build_object('id',e.id,'domain',e.domain,'eventType',e.event_type,'sourceSnapshotId',e.source_snapshot_id,'sourceVersion',e.source_version,'status',e.status,'comparisonStatus',e.comparison_status,'attempts',e.attempts,'occurredAt',to_char(e.occurred_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"'),'receivedAt',to_char(e.received_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"'),'processedAt',CASE WHEN e.processed_at IS NULL THEN NULL ELSE to_char(e.processed_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') END,'nextRetryAt',CASE WHEN e.next_retry_at IS NULL THEN NULL ELSE to_char(e.next_retry_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') END,'errorCode',e.error_code,'errorSummary',e.error_summary,'comparedCount',e.compared_count,'mismatchCount',e.mismatch_count,'workerId',e.worker_id)";

pub enum RetryOutcome {
    Forbidden,
    NotFound,
    Conflict,
    Retried(Value),
}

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
    target: Option<Uuid>,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO shadow_monitoring_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,$4,$5,$6)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(action)
    .bind(outcome)
    .bind(target)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn summary(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
) -> Result<Option<Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    let permitted: bool = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT {PERMITTED}")))
        .bind(actor)
        .fetch_one(&mut *tx)
        .await?;
    if !permitted {
        return Ok(None);
    }

    let totals = sqlx::query(
        r#"SELECT
            count(*)::bigint AS total,
            count(*) FILTER (WHERE status='PENDING')::bigint AS pending,
            count(*) FILTER (WHERE status='PROCESSING')::bigint AS processing,
            count(*) FILTER (WHERE status='SUCCEEDED')::bigint AS succeeded,
            count(*) FILTER (WHERE status='FAILED')::bigint AS failed,
            count(*) FILTER (WHERE comparison_status='MATCH')::bigint AS matched,
            count(*) FILTER (WHERE comparison_status='MISMATCH')::bigint AS mismatched,
            count(*) FILTER (WHERE comparison_status='UNCOMPARED')::bigint AS uncompared,
            count(*) FILTER (WHERE comparison_status='INTENTIONAL_DIFF')::bigint AS intentional_diff,
            (SELECT to_char(min(occurred_at) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') FROM shadow_executions WHERE status IN ('PENDING','PROCESSING')) AS oldest_pending_at,
            (SELECT GREATEST(0, FLOOR(EXTRACT(EPOCH FROM (clock_timestamp() - min(occurred_at)))))::bigint FROM shadow_executions WHERE status IN ('PENDING','PROCESSING')) AS oldest_pending_age_seconds,
            (SELECT to_char(max(processed_at) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') FROM shadow_executions WHERE processed_at IS NOT NULL) AS last_processed_at,
            (SELECT source_snapshot_id FROM shadow_executions ORDER BY received_at DESC, id DESC LIMIT 1) AS latest_source_snapshot_id
          FROM shadow_executions"#,
    )
    .fetch_one(&mut *tx)
    .await?;

    let domains: Vec<Value> = sqlx::query_scalar(
        r#"SELECT json_build_object(
            'domain', c.domain,
            'coverageState', c.coverage_state,
            'sourceSnapshotId', COALESCE(c.source_snapshot_id, (SELECT e2.source_snapshot_id FROM shadow_executions e2 WHERE e2.domain=c.domain ORDER BY e2.received_at DESC, e2.id DESC LIMIT 1)),
            'lastProcessedAt', CASE WHEN COALESCE(c.last_processed_at, max(e.processed_at)) IS NULL THEN NULL ELSE to_char(COALESCE(c.last_processed_at, max(e.processed_at)) AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END,
            'notes', c.notes,
            'totalEvents', count(e.id)::bigint,
            'pending', count(e.id) FILTER (WHERE e.status='PENDING')::bigint,
            'processing', count(e.id) FILTER (WHERE e.status='PROCESSING')::bigint,
            'succeeded', count(e.id) FILTER (WHERE e.status='SUCCEEDED')::bigint,
            'failed', count(e.id) FILTER (WHERE e.status='FAILED')::bigint,
            'matched', count(e.id) FILTER (WHERE e.comparison_status='MATCH')::bigint,
            'mismatched', count(e.id) FILTER (WHERE e.comparison_status='MISMATCH')::bigint,
            'uncompared', count(e.id) FILTER (WHERE e.comparison_status='UNCOMPARED')::bigint,
            'intentionalDiff', count(e.id) FILTER (WHERE e.comparison_status='INTENTIONAL_DIFF')::bigint
          )
          FROM shadow_domain_coverage c
          LEFT JOIN shadow_executions e ON e.domain = c.domain
          GROUP BY c.domain, c.coverage_state, c.source_snapshot_id, c.last_processed_at, c.notes
          ORDER BY CASE c.coverage_state WHEN 'CAPTURED' THEN 0 WHEN 'PARTIAL' THEN 1 ELSE 2 END, c.domain ASC"#,
    )
    .fetch_all(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO shadow_monitoring_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'shadow.summary','success')",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Some(json!({
        "totals": {
            "total": totals.try_get::<i64, _>("total")?,
            "pending": totals.try_get::<i64, _>("pending")?,
            "processing": totals.try_get::<i64, _>("processing")?,
            "succeeded": totals.try_get::<i64, _>("succeeded")?,
            "failed": totals.try_get::<i64, _>("failed")?,
        },
        "comparisons": {
            "matched": totals.try_get::<i64, _>("matched")?,
            "mismatched": totals.try_get::<i64, _>("mismatched")?,
            "uncompared": totals.try_get::<i64, _>("uncompared")?,
            "intentionalDiff": totals.try_get::<i64, _>("intentional_diff")?,
        },
        "oldestPendingAt": totals.try_get::<Option<String>, _>("oldest_pending_at")?,
        "oldestPendingAgeSeconds": totals.try_get::<Option<i64>, _>("oldest_pending_age_seconds")?,
        "lastProcessedAt": totals.try_get::<Option<String>, _>("last_processed_at")?,
        "latestSourceSnapshotId": totals.try_get::<Option<String>, _>("latest_source_snapshot_id")?,
        "domains": domains,
    })))
}

pub async fn list_events(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    q: &ValidatedEventsQuery,
) -> Result<Option<(Vec<Value>, i64)>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    let permitted: bool = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT {PERMITTED}")))
        .bind(actor)
        .fetch_one(&mut *tx)
        .await?;
    if !permitted {
        return Ok(None);
    }

    let filter = " FROM shadow_executions e WHERE ($1::text IS NULL OR e.domain=$1) AND ($2::text IS NULL OR e.status=$2) AND ($3::text IS NULL OR e.comparison_status=$3) AND ($4::text IS NULL OR e.event_type=$4) AND ($5::text IS NULL OR e.occurred_at >= ($5::date::timestamp AT TIME ZONE 'Asia/Jakarta')) AND ($6::text IS NULL OR e.occurred_at < (($6::date+1)::timestamp AT TIME ZONE 'Asia/Jakarta'))";

    let total: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT count(*) {filter}")))
        .bind(&q.domain)
        .bind(&q.status)
        .bind(&q.comparison_status)
        .bind(&q.event_type)
        .bind(&q.from)
        .bind(&q.to)
        .fetch_one(&mut *tx)
        .await?;

    let rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {EVENT_OBJECT} {filter} ORDER BY e.received_at DESC, e.id DESC LIMIT $7 OFFSET $8"
    )))
    .bind(&q.domain)
    .bind(&q.status)
    .bind(&q.comparison_status)
    .bind(&q.event_type)
    .bind(&q.from)
    .bind(&q.to)
    .bind(q.limit)
    .bind(q.offset)
    .fetch_all(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO shadow_monitoring_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'shadow.events_list','success')",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Some((rows, total)))
}

pub async fn event_detail(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    event_id: Uuid,
) -> Result<Option<Option<Value>>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    let permitted: bool = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT {PERMITTED}")))
        .bind(actor)
        .fetch_one(&mut *tx)
        .await?;
    if !permitted {
        return Ok(None);
    }

    let row: Option<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {EVENT_OBJECT} FROM shadow_executions e WHERE e.id=$1 LIMIT 1"
    )))
    .bind(event_id)
    .fetch_optional(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO shadow_monitoring_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'shadow.event_detail',$4,$5)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(if row.is_some() { "success" } else { "denied" })
    .bind(event_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Some(row))
}

pub async fn retry_event(
    pool: &PgPool,
    actor: Uuid,
    session: &[u8],
    csrf: &[u8],
    request: Uuid,
    event_id: Uuid,
) -> Result<RetryOutcome, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE")
        .bind(actor)
        .bind(session)
        .fetch_optional(&mut *tx)
        .await?;

    let permitted: bool = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT EXISTS (SELECT 1 FROM identity_users u JOIN identity_sessions ss ON ss.user_id=u.id WHERE u.id=$1 AND u.enabled AND ss.token_hash=$2 AND ss.csrf_hash=$3 AND ss.revoked_at IS NULL AND ss.expires_at>clock_timestamp()) AND {PERMITTED}"
    )))
    .bind(actor)
    .bind(session)
    .bind(csrf)
    .fetch_one(&mut *tx)
    .await?;

    if !permitted {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "shadow.event_retry",
            "denied",
            Some(event_id),
        )
        .await?;
        return Ok(RetryOutcome::Forbidden);
    }

    let current: Option<String> =
        sqlx::query_scalar("SELECT status FROM shadow_executions WHERE id=$1 FOR UPDATE")
            .bind(event_id)
            .fetch_optional(&mut *tx)
            .await?;

    let Some(status) = current else {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "shadow.event_retry",
            "denied",
            Some(event_id),
        )
        .await?;
        return Ok(RetryOutcome::NotFound);
    };

    if !domain::can_retry(&status) {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "shadow.event_retry",
            "denied",
            Some(event_id),
        )
        .await?;
        return Ok(RetryOutcome::Conflict);
    }

    let updated: Value = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "UPDATE shadow_executions e SET status='PENDING', next_retry_at=clock_timestamp(), error_code=NULL, error_summary=NULL, updated_at=clock_timestamp() WHERE e.id=$1 RETURNING {EVENT_OBJECT}"
    )))
    .bind(event_id)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO shadow_monitoring_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'shadow.event_retry','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(event_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(RetryOutcome::Retried(updated))
}

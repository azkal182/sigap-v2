use super::application::{
    CorrectHealthVisitInput, CreateHealthVisitInput, ReturnHealthVisitInput, ValidatedListQuery,
    ValidatedLookupQuery,
};
use serde_json::Value;
use sqlx::{PgPool, Row};
use uuid::Uuid;

const VISIT_OBJECT: &str = r#"json_build_object(
  'id', v.id,
  'studentId', v.student_id,
  'studentName', s.name,
  'studentNis', s.nis,
  'dormitoryId', v.dormitory_id,
  'dormitoryName', d.name,
  'groupScope', v.group_scope,
  'arrivedAt', to_char(v.arrived_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  'returnedAt', CASE WHEN v.returned_at IS NULL THEN NULL ELSE to_char(v.returned_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END,
  'isInpatient', v.is_inpatient,
  'complaint', v.complaint,
  'careNote', v.care_note,
  'source', v.source,
  'legacyPermitId', v.legacy_permit_id,
  'revision', v.revision
)"#;

pub enum WriteOutcome {
    Ok(Value),
    Forbidden,
    NotFound,
    Conflict,
    Invalid,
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
        "INSERT INTO health_visit_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,$4,$5,$6)",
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

pub async fn list(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    q: &ValidatedListQuery,
) -> Result<Option<(Vec<Value>, i64)>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    let permitted: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE ap.resource='health.visit' AND ap.action='view'))",
    )
    .bind(actor)
    .fetch_one(&mut *tx)
    .await?;
    if !permitted {
        return Ok(None);
    }

    // Search only student name/NIS (never complaint/care_note) to avoid sensitive health terms in query logs.
    let filter = r#" FROM health_visits v
      JOIN academic_students s ON s.id=v.student_id
      JOIN academic_dormitories d ON d.id=v.dormitory_id
      WHERE v.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
        AND ($2::uuid IS NULL OR v.dormitory_id=$2)
        AND ($3::uuid IS NULL OR v.student_id=$3)
        AND ($4::text IS NULL
             OR ($4='ACTIVE' AND v.returned_at IS NULL)
             OR ($4='INPATIENT' AND v.returned_at IS NULL AND v.is_inpatient)
             OR ($4='RETURNED' AND v.returned_at IS NOT NULL))
        AND ($5::text IS NULL OR s.name ILIKE '%' || $5 || '%' OR s.nis ILIKE '%' || $5 || '%')
        AND ($6::text IS NULL OR v.source=$6)"#;

    let total: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT count(*) {filter}")))
        .bind(actor)
        .bind(q.dormitory_id)
        .bind(q.student_id)
        .bind(&q.state)
        .bind(&q.search)
        .bind(&q.source)
        .fetch_one(&mut *tx)
        .await?;

    let rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {VISIT_OBJECT} {filter} ORDER BY (v.returned_at IS NOT NULL) ASC, v.arrived_at DESC, v.id DESC LIMIT $7 OFFSET $8"
    )))
    .bind(actor)
    .bind(q.dormitory_id)
    .bind(q.student_id)
    .bind(&q.state)
    .bind(&q.search)
    .bind(&q.source)
    .bind(q.limit)
    .bind(q.offset)
    .fetch_all(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO health_visit_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'health.visit_list','success')",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Some((rows, total)))
}

pub async fn lookup_students(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    q: &ValidatedLookupQuery,
) -> Result<Option<Vec<Value>>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    let permitted: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE ap.resource='health.visit' AND ap.action='record'))",
    )
    .bind(actor)
    .fetch_one(&mut *tx)
    .await?;
    if !permitted {
        return Ok(None);
    }

    let rows: Vec<Value> = sqlx::query_scalar(
        r#"SELECT json_build_object(
            'id', s.id,
            'nis', s.nis,
            'name', s.name,
            'dormitoryId', d.id,
            'dormitoryName', d.name,
            'className', c.name,
            'groupScope', s.group_scope,
            'hasActiveHealthVisit', EXISTS(
                SELECT 1 FROM health_visits hv
                WHERE hv.student_id = s.id AND hv.returned_at IS NULL
            )
        )
        FROM academic_students s
        JOIN academic_dormitories d ON d.id = s.dormitory_id
        LEFT JOIN academic_classes c ON c.id = s.class_id
        WHERE s.status = 'ACTIVE'
          AND s.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
          AND (position(lower($2) in lower(s.name)) > 0 OR position(lower($2) in lower(s.nis)) > 0)
        ORDER BY s.name ASC, s.nis ASC
        LIMIT $3"#,
    )
    .bind(actor)
    .bind(&q.search)
    .bind(q.limit)
    .fetch_all(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO health_visit_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'health.student_lookup','success')",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Some(rows))
}

pub async fn create(
    pool: &PgPool,
    actor: Uuid,
    session: &[u8],
    csrf: &[u8],
    request: Uuid,
    input: &CreateHealthVisitInput,
) -> Result<WriteOutcome, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE")
        .bind(actor)
        .bind(session)
        .fetch_optional(&mut *tx)
        .await?;
    let permitted: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions ss ON ss.user_id=u.id WHERE u.id=$1 AND u.enabled AND ss.token_hash=$2 AND ss.csrf_hash=$3 AND ss.revoked_at IS NULL AND ss.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE ap.resource='health.visit' AND ap.action='record'))",
    )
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
            "health.visit_create",
            "denied",
            None,
        )
        .await?;
        return Ok(WriteOutcome::Forbidden);
    }

    let student = sqlx::query(
        "SELECT s.dormitory_id, s.group_scope FROM academic_students s WHERE s.id=$2 AND s.status='ACTIVE' AND s.dormitory_id IS NOT NULL AND s.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id=s.id) FOR UPDATE",
    )
    .bind(actor)
    .bind(input.student_id)
    .fetch_optional(&mut *tx)
    .await?;
    let Some(student) = student else {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "health.visit_create",
            "denied",
            Some(input.student_id),
        )
        .await?;
        return Ok(WriteOutcome::NotFound);
    };
    let dormitory_id: Uuid = student.try_get("dormitory_id")?;
    let group_scope: String = student.try_get("group_scope")?;

    let active_exists: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM health_visits WHERE student_id=$1 AND returned_at IS NULL)",
    )
    .bind(input.student_id)
    .fetch_one(&mut *tx)
    .await?;
    if active_exists {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "health.visit_create",
            "denied",
            Some(input.student_id),
        )
        .await?;
        return Ok(WriteOutcome::Conflict);
    }

    let visit_id = Uuid::new_v4();
    let complaint = input.complaint.trim().to_string();
    let care_note = input
        .care_note
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let insert_res = sqlx::query(
        r#"INSERT INTO health_visits(
             id, student_id, dormitory_id, group_scope, arrived_at, returned_at,
             is_inpatient, complaint, care_note, recorded_by_user_id, revision, source
           ) VALUES (
             $1, $2, $3, $4,
             COALESCE($5::timestamptz, clock_timestamp()),
             NULL,
             $6, $7, $8, $9, 0, 'OPERATIONAL'
           )"#,
    )
    .bind(visit_id)
    .bind(input.student_id)
    .bind(dormitory_id)
    .bind(&group_scope)
    .bind(&input.arrived_at)
    .bind(input.is_inpatient)
    .bind(&complaint)
    .bind(&care_note)
    .bind(actor)
    .execute(&mut *tx)
    .await;

    if let Err(err) = insert_res {
        if let sqlx::Error::Database(db_err) = &err
            && db_err.code().as_deref() == Some("23505")
        {
            tx.rollback().await?;
            audit(
                pool,
                Some(actor),
                request,
                "health.visit_create",
                "denied",
                Some(input.student_id),
            )
            .await?;
            return Ok(WriteOutcome::Conflict);
        }
        return Err(err);
    }

    let created: Value = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {VISIT_OBJECT} FROM health_visits v JOIN academic_students s ON s.id=v.student_id JOIN academic_dormitories d ON d.id=v.dormitory_id WHERE v.id=$1"
    )))
    .bind(visit_id)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO health_visit_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'health.visit_create','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(visit_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(WriteOutcome::Ok(created))
}

pub async fn record_return(
    pool: &PgPool,
    actor: Uuid,
    session: &[u8],
    csrf: &[u8],
    request: Uuid,
    visit_id: Uuid,
    input: &ReturnHealthVisitInput,
) -> Result<WriteOutcome, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE")
        .bind(actor)
        .bind(session)
        .fetch_optional(&mut *tx)
        .await?;
    let permitted: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions ss ON ss.user_id=u.id WHERE u.id=$1 AND u.enabled AND ss.token_hash=$2 AND ss.csrf_hash=$3 AND ss.revoked_at IS NULL AND ss.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE ap.resource='health.visit' AND ap.action='record'))",
    )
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
            "health.visit_return",
            "denied",
            Some(visit_id),
        )
        .await?;
        return Ok(WriteOutcome::Forbidden);
    }

    let row = sqlx::query(
        "SELECT v.revision, v.returned_at IS NOT NULL AS already_returned, (COALESCE($3::timestamptz, clock_timestamp()) < v.arrived_at) AS before_arrived FROM health_visits v WHERE v.id=$2 AND v.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) FOR UPDATE",
    )
    .bind(actor)
    .bind(visit_id)
    .bind(&input.returned_at)
    .fetch_optional(&mut *tx)
    .await?;
    let Some(row) = row else {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "health.visit_return",
            "denied",
            Some(visit_id),
        )
        .await?;
        return Ok(WriteOutcome::NotFound);
    };
    let revision: i32 = row.try_get("revision")?;
    let already_returned: bool = row.try_get("already_returned")?;
    let before_arrived: bool = row.try_get("before_arrived")?;

    if already_returned || revision != input.expected_revision {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "health.visit_return",
            "denied",
            Some(visit_id),
        )
        .await?;
        return Ok(WriteOutcome::Conflict);
    }
    if before_arrived {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "health.visit_return",
            "denied",
            Some(visit_id),
        )
        .await?;
        return Ok(WriteOutcome::Invalid);
    }

    sqlx::query(
        "UPDATE health_visits SET returned_at=COALESCE($2::timestamptz, clock_timestamp()), returned_by_user_id=$3, revision=revision+1, updated_at=clock_timestamp() WHERE id=$1",
    )
    .bind(visit_id)
    .bind(&input.returned_at)
    .bind(actor)
    .execute(&mut *tx)
    .await?;

    let updated: Value = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {VISIT_OBJECT} FROM health_visits v JOIN academic_students s ON s.id=v.student_id JOIN academic_dormitories d ON d.id=v.dormitory_id WHERE v.id=$1"
    )))
    .bind(visit_id)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO health_visit_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'health.visit_return','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(visit_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(WriteOutcome::Ok(updated))
}

pub async fn correct(
    pool: &PgPool,
    actor: Uuid,
    session: &[u8],
    csrf: &[u8],
    request: Uuid,
    visit_id: Uuid,
    input: &CorrectHealthVisitInput,
) -> Result<WriteOutcome, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE")
        .bind(actor)
        .bind(session)
        .fetch_optional(&mut *tx)
        .await?;
    let permitted: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions ss ON ss.user_id=u.id WHERE u.id=$1 AND u.enabled AND ss.token_hash=$2 AND ss.csrf_hash=$3 AND ss.revoked_at IS NULL AND ss.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE ap.resource='health.visit' AND ap.action='correct'))",
    )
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
            "health.visit_correct",
            "denied",
            Some(visit_id),
        )
        .await?;
        return Ok(WriteOutcome::Forbidden);
    }

    let row = sqlx::query(
        "SELECT v.student_id, v.revision, to_char(v.arrived_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS old_arrived, CASE WHEN v.returned_at IS NULL THEN NULL ELSE to_char(v.returned_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') END AS old_returned, v.is_inpatient AS old_inpatient FROM health_visits v WHERE v.id=$2 AND v.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) FOR UPDATE",
    )
    .bind(actor)
    .bind(visit_id)
    .fetch_optional(&mut *tx)
    .await?;
    let Some(row) = row else {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "health.visit_correct",
            "denied",
            Some(visit_id),
        )
        .await?;
        return Ok(WriteOutcome::NotFound);
    };
    let student_id: Uuid = row.try_get("student_id")?;
    let revision: i32 = row.try_get("revision")?;
    let old_arrived: String = row.try_get("old_arrived")?;
    let old_returned: Option<String> = row.try_get("old_returned")?;
    let old_inpatient: bool = row.try_get("old_inpatient")?;

    if revision != input.expected_revision {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "health.visit_correct",
            "denied",
            Some(visit_id),
        )
        .await?;
        return Ok(WriteOutcome::Conflict);
    }

    if input.returned_at.is_none() {
        let other_active: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM health_visits WHERE student_id=$1 AND id<>$2 AND returned_at IS NULL)",
        )
        .bind(student_id)
        .bind(visit_id)
        .fetch_one(&mut *tx)
        .await?;
        if other_active {
            tx.rollback().await?;
            audit(
                pool,
                Some(actor),
                request,
                "health.visit_correct",
                "denied",
                Some(visit_id),
            )
            .await?;
            return Ok(WriteOutcome::Conflict);
        }
    }

    let complaint = input.complaint.trim().to_string();
    let care_note = input
        .care_note
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let reason = input.reason.trim().to_string();

    sqlx::query(
        r#"UPDATE health_visits
           SET arrived_at=$2::timestamptz,
               returned_at=$3::timestamptz,
               is_inpatient=$4,
               complaint=$5,
               care_note=$6,
               returned_by_user_id=CASE WHEN $3::timestamptz IS NULL THEN NULL ELSE COALESCE(returned_by_user_id, $7) END,
               revision=revision+1,
               updated_at=clock_timestamp()
           WHERE id=$1"#,
    )
    .bind(visit_id)
    .bind(&input.arrived_at)
    .bind(&input.returned_at)
    .bind(input.is_inpatient)
    .bind(&complaint)
    .bind(&care_note)
    .bind(actor)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        r#"INSERT INTO health_visit_corrections(
             id, visit_id, actor_id, old_arrived_at, new_arrived_at,
             old_returned_at, new_returned_at, old_is_inpatient, new_is_inpatient, reason
           ) VALUES (
             $1, $2, $3, $4::timestamptz, $5::timestamptz,
             $6::timestamptz, $7::timestamptz, $8, $9, $10
           )"#,
    )
    .bind(Uuid::new_v4())
    .bind(visit_id)
    .bind(actor)
    .bind(&old_arrived)
    .bind(&input.arrived_at)
    .bind(&old_returned)
    .bind(&input.returned_at)
    .bind(old_inpatient)
    .bind(input.is_inpatient)
    .bind(&reason)
    .execute(&mut *tx)
    .await?;

    let updated: Value = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {VISIT_OBJECT} FROM health_visits v JOIN academic_students s ON s.id=v.student_id JOIN academic_dormitories d ON d.id=v.dormitory_id WHERE v.id=$1"
    )))
    .bind(visit_id)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO health_visit_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'health.visit_correct','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(visit_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(WriteOutcome::Ok(updated))
}

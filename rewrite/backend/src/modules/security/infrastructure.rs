use super::application::{
    CorrectGatePassInput, ExtendGatePassInput, RecordDepartureInput, RecordReturnInput,
    ValidatedListQuery, ValidatedLookupQuery,
};
use serde_json::Value;
use sqlx::{PgPool, Row};
use uuid::Uuid;

const PASS_OBJECT: &str = r#"json_build_object(
  'id', p.id,
  'studentId', p.student_id,
  'studentName', s.name,
  'studentNis', s.nis,
  'dormitoryId', p.dormitory_id,
  'dormitoryName', d.name,
  'groupScope', p.group_scope,
  'departedAt', to_char(p.departed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  'expectedReturnAt', CASE WHEN p.expected_return_at IS NULL THEN NULL ELSE to_char(p.expected_return_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END,
  'returnedAt', CASE WHEN p.returned_at IS NULL THEN NULL ELSE to_char(p.returned_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END,
  'isOverdue', (p.returned_at IS NULL AND p.expected_return_at IS NOT NULL AND p.expected_return_at < clock_timestamp()),
  'destination', p.destination,
  'note', p.note,
  'source', p.source,
  'legacyPermitId', p.legacy_permit_id,
  'revision', p.revision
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
        "INSERT INTO security_gate_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,$4,$5,$6)",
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
        "SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE ap.resource='security.gate' AND ap.action='view'))",
    )
    .bind(actor)
    .fetch_one(&mut *tx)
    .await?;
    if !permitted {
        return Ok(None);
    }

    let filter = r#" FROM security_gate_passes p
      JOIN academic_students s ON s.id=p.student_id
      JOIN academic_dormitories d ON d.id=p.dormitory_id
      WHERE p.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
        AND ($2::uuid IS NULL OR p.dormitory_id=$2)
        AND ($3::uuid IS NULL OR p.student_id=$3)
        AND ($4::text IS NULL
             OR ($4='OUT' AND p.returned_at IS NULL)
             OR ($4='RETURNED' AND p.returned_at IS NOT NULL)
             OR ($4='OVERDUE' AND p.returned_at IS NULL AND p.expected_return_at IS NOT NULL AND p.expected_return_at < clock_timestamp()))
        AND ($5::text IS NULL OR s.name ILIKE '%' || $5 || '%' OR s.nis ILIKE '%' || $5 || '%' OR p.destination ILIKE '%' || $5 || '%')
        AND ($6::text IS NULL OR p.source=$6)"#;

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
        "SELECT {PASS_OBJECT} {filter} ORDER BY (p.returned_at IS NOT NULL) ASC, p.departed_at DESC, p.id DESC LIMIT $7 OFFSET $8"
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
        "INSERT INTO security_gate_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'security.gate_list','success')",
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
        "SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE ap.resource='security.gate' AND ap.action='record'))",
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
            'hasActiveGatePass', EXISTS(
                SELECT 1 FROM security_gate_passes gp
                WHERE gp.student_id = s.id AND gp.returned_at IS NULL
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
        "INSERT INTO security_gate_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'security.student_lookup','success')",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Some(rows))
}

pub async fn record_departure(
    pool: &PgPool,
    actor: Uuid,
    session: &[u8],
    csrf: &[u8],
    request: Uuid,
    input: &RecordDepartureInput,
) -> Result<WriteOutcome, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE")
        .bind(actor)
        .bind(session)
        .fetch_optional(&mut *tx)
        .await?;
    let permitted: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions ss ON ss.user_id=u.id WHERE u.id=$1 AND u.enabled AND ss.token_hash=$2 AND ss.csrf_hash=$3 AND ss.revoked_at IS NULL AND ss.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE ap.resource='security.gate' AND ap.action='record'))",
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
            "security.gate_depart",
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
            "security.gate_depart",
            "denied",
            Some(input.student_id),
        )
        .await?;
        return Ok(WriteOutcome::NotFound);
    };
    let dormitory_id: Uuid = student.try_get("dormitory_id")?;
    let group_scope: String = student.try_get("group_scope")?;

    let already_out: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM security_gate_passes WHERE student_id=$1 AND returned_at IS NULL)",
    )
    .bind(input.student_id)
    .fetch_one(&mut *tx)
    .await?;
    if already_out {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "security.gate_depart",
            "denied",
            Some(input.student_id),
        )
        .await?;
        return Ok(WriteOutcome::Conflict);
    }

    let valid_interval: bool = sqlx::query_scalar(
        "SELECT ($2::text IS NULL) OR ($2::timestamptz >= COALESCE($1::timestamptz, clock_timestamp()))",
    )
    .bind(&input.departed_at)
    .bind(&input.expected_return_at)
    .fetch_one(&mut *tx)
    .await?;
    if !valid_interval {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "security.gate_depart",
            "denied",
            Some(input.student_id),
        )
        .await?;
        return Ok(WriteOutcome::Invalid);
    }

    let id = Uuid::new_v4();
    let trimmed_dest = input.destination.trim();
    let trimmed_note = input
        .note
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    sqlx::query(
        "INSERT INTO security_gate_passes(id,student_id,dormitory_id,group_scope,departed_at,expected_return_at,destination,note,recorded_by_user_id) VALUES($1,$2,$3,$4,COALESCE($5::timestamptz, clock_timestamp()),$6::timestamptz,$7,$8,$9)",
    )
    .bind(id)
    .bind(input.student_id)
    .bind(dormitory_id)
    .bind(&group_scope)
    .bind(&input.departed_at)
    .bind(&input.expected_return_at)
    .bind(trimmed_dest)
    .bind(trimmed_note)
    .bind(actor)
    .execute(&mut *tx)
    .await?;

    let created: Value = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {PASS_OBJECT} FROM security_gate_passes p JOIN academic_students s ON s.id=p.student_id JOIN academic_dormitories d ON d.id=p.dormitory_id WHERE p.id=$1"
    )))
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO security_gate_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'security.gate_depart','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(id)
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
    pass_id: Uuid,
    input: &RecordReturnInput,
) -> Result<WriteOutcome, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE")
        .bind(actor)
        .bind(session)
        .fetch_optional(&mut *tx)
        .await?;
    let permitted: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions ss ON ss.user_id=u.id WHERE u.id=$1 AND u.enabled AND ss.token_hash=$2 AND ss.csrf_hash=$3 AND ss.revoked_at IS NULL AND ss.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE ap.resource='security.gate' AND ap.action='record'))",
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
            "security.gate_return",
            "denied",
            Some(pass_id),
        )
        .await?;
        return Ok(WriteOutcome::Forbidden);
    }

    let existing = sqlx::query(
        "SELECT p.revision, p.returned_at IS NOT NULL AS already_returned, (COALESCE($3::timestamptz, clock_timestamp()) >= p.departed_at) AS valid_return FROM security_gate_passes p WHERE p.id=$2 AND p.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) FOR UPDATE OF p",
    )
    .bind(actor)
    .bind(pass_id)
    .bind(&input.returned_at)
    .fetch_optional(&mut *tx)
    .await?;
    let Some(row) = existing else {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "security.gate_return",
            "denied",
            Some(pass_id),
        )
        .await?;
        return Ok(WriteOutcome::NotFound);
    };
    let revision: i32 = row.try_get("revision")?;
    let already_returned: bool = row.try_get("already_returned")?;
    let valid_return: bool = row.try_get("valid_return")?;
    if already_returned || revision != input.expected_revision {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "security.gate_return",
            "denied",
            Some(pass_id),
        )
        .await?;
        return Ok(WriteOutcome::Conflict);
    }
    if !valid_return {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "security.gate_return",
            "denied",
            Some(pass_id),
        )
        .await?;
        return Ok(WriteOutcome::Invalid);
    }

    sqlx::query(
        "UPDATE security_gate_passes SET returned_at=COALESCE($2::timestamptz, clock_timestamp()), returned_by_user_id=$3, revision=revision+1, updated_at=clock_timestamp() WHERE id=$1",
    )
    .bind(pass_id)
    .bind(&input.returned_at)
    .bind(actor)
    .execute(&mut *tx)
    .await?;

    let updated: Value = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {PASS_OBJECT} FROM security_gate_passes p JOIN academic_students s ON s.id=p.student_id JOIN academic_dormitories d ON d.id=p.dormitory_id WHERE p.id=$1"
    )))
    .bind(pass_id)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO security_gate_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'security.gate_return','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(pass_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(WriteOutcome::Ok(updated))
}

pub async fn extend_expected_return(
    pool: &PgPool,
    actor: Uuid,
    session: &[u8],
    csrf: &[u8],
    request: Uuid,
    pass_id: Uuid,
    input: &ExtendGatePassInput,
) -> Result<WriteOutcome, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE")
        .bind(actor)
        .bind(session)
        .fetch_optional(&mut *tx)
        .await?;
    let permitted: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions ss ON ss.user_id=u.id WHERE u.id=$1 AND u.enabled AND ss.token_hash=$2 AND ss.csrf_hash=$3 AND ss.revoked_at IS NULL AND ss.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE ap.resource='security.gate' AND ap.action='record'))",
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
            "security.gate_extend",
            "denied",
            Some(pass_id),
        )
        .await?;
        return Ok(WriteOutcome::Forbidden);
    }

    let existing = sqlx::query(
        "SELECT p.revision, p.returned_at IS NOT NULL AS already_returned, ($3::timestamptz >= p.departed_at AND (p.expected_return_at IS NULL OR $3::timestamptz > p.expected_return_at)) AS valid_extension FROM security_gate_passes p WHERE p.id=$2 AND p.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) FOR UPDATE OF p",
    )
    .bind(actor)
    .bind(pass_id)
    .bind(&input.expected_return_at)
    .fetch_optional(&mut *tx)
    .await?;
    let Some(row) = existing else {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "security.gate_extend",
            "denied",
            Some(pass_id),
        )
        .await?;
        return Ok(WriteOutcome::NotFound);
    };
    let revision: i32 = row.try_get("revision")?;
    let already_returned: bool = row.try_get("already_returned")?;
    let valid_extension: bool = row.try_get("valid_extension")?;
    if already_returned || revision != input.expected_revision {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "security.gate_extend",
            "denied",
            Some(pass_id),
        )
        .await?;
        return Ok(WriteOutcome::Conflict);
    }
    if !valid_extension {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "security.gate_extend",
            "denied",
            Some(pass_id),
        )
        .await?;
        return Ok(WriteOutcome::Invalid);
    }

    let reason = input
        .reason
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Perpanjangan rencana kembali");

    sqlx::query(
        r#"INSERT INTO security_gate_pass_corrections(
             id, pass_id, actor_id, old_departed_at, new_departed_at,
             old_expected_return_at, new_expected_return_at,
             old_returned_at, new_returned_at, reason
           )
           SELECT $1, p.id, $2, p.departed_at, p.departed_at,
                  p.expected_return_at, $3::timestamptz,
                  p.returned_at, p.returned_at, $4
           FROM security_gate_passes p WHERE p.id=$5"#,
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(&input.expected_return_at)
    .bind(reason)
    .bind(pass_id)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "UPDATE security_gate_passes SET expected_return_at=$2::timestamptz, revision=revision+1, updated_at=clock_timestamp() WHERE id=$1",
    )
    .bind(pass_id)
    .bind(&input.expected_return_at)
    .execute(&mut *tx)
    .await?;

    let updated: Value = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {PASS_OBJECT} FROM security_gate_passes p JOIN academic_students s ON s.id=p.student_id JOIN academic_dormitories d ON d.id=p.dormitory_id WHERE p.id=$1"
    )))
    .bind(pass_id)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO security_gate_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'security.gate_extend','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(pass_id)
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
    pass_id: Uuid,
    input: &CorrectGatePassInput,
) -> Result<WriteOutcome, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE")
        .bind(actor)
        .bind(session)
        .fetch_optional(&mut *tx)
        .await?;
    let permitted: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions ss ON ss.user_id=u.id WHERE u.id=$1 AND u.enabled AND ss.token_hash=$2 AND ss.csrf_hash=$3 AND ss.revoked_at IS NULL AND ss.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE ap.resource='security.gate' AND ap.action='correct'))",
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
            "security.gate_correct",
            "denied",
            Some(pass_id),
        )
        .await?;
        return Ok(WriteOutcome::Forbidden);
    }

    let existing = sqlx::query(
        "SELECT p.student_id, p.revision, p.returned_at IS NOT NULL AS was_returned FROM security_gate_passes p WHERE p.id=$2 AND p.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) FOR UPDATE OF p",
    )
    .bind(actor)
    .bind(pass_id)
    .fetch_optional(&mut *tx)
    .await?;
    let Some(row) = existing else {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "security.gate_correct",
            "denied",
            Some(pass_id),
        )
        .await?;
        return Ok(WriteOutcome::NotFound);
    };
    let student_id: Uuid = row.try_get("student_id")?;
    let revision: i32 = row.try_get("revision")?;
    let was_returned: bool = row.try_get("was_returned")?;
    if revision != input.expected_revision {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "security.gate_correct",
            "denied",
            Some(pass_id),
        )
        .await?;
        return Ok(WriteOutcome::Conflict);
    }
    // Re-opening a returned pass is rejected if the student already has another active pass.
    if was_returned && input.returned_at.is_none() {
        let other_active: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM security_gate_passes WHERE student_id=$1 AND id<>$2 AND returned_at IS NULL)",
        )
        .bind(student_id)
        .bind(pass_id)
        .fetch_one(&mut *tx)
        .await?;
        if other_active {
            tx.rollback().await?;
            audit(
                pool,
                Some(actor),
                request,
                "security.gate_correct",
                "denied",
                Some(pass_id),
            )
            .await?;
            return Ok(WriteOutcome::Conflict);
        }
    }

    let trimmed_dest = input.destination.trim();
    let trimmed_note = input
        .note
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    sqlx::query(
        r#"INSERT INTO security_gate_pass_corrections(
             id, pass_id, actor_id, old_departed_at, new_departed_at,
             old_expected_return_at, new_expected_return_at,
             old_returned_at, new_returned_at, reason
           )
           SELECT $1, p.id, $2, p.departed_at, $3::timestamptz,
                  p.expected_return_at, $4::timestamptz,
                  p.returned_at, $5::timestamptz, $6
           FROM security_gate_passes p WHERE p.id=$7"#,
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(&input.departed_at)
    .bind(&input.expected_return_at)
    .bind(&input.returned_at)
    .bind(input.reason.trim())
    .bind(pass_id)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "UPDATE security_gate_passes SET departed_at=$2::timestamptz, expected_return_at=$3::timestamptz, returned_at=$4::timestamptz, destination=$5, note=$6, revision=revision+1, updated_at=clock_timestamp() WHERE id=$1",
    )
    .bind(pass_id)
    .bind(&input.departed_at)
    .bind(&input.expected_return_at)
    .bind(&input.returned_at)
    .bind(trimmed_dest)
    .bind(trimmed_note)
    .execute(&mut *tx)
    .await?;

    let updated: Value = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {PASS_OBJECT} FROM security_gate_passes p JOIN academic_students s ON s.id=p.student_id JOIN academic_dormitories d ON d.id=p.dormitory_id WHERE p.id=$1"
    )))
    .bind(pass_id)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO security_gate_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'security.gate_correct','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(pass_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(WriteOutcome::Ok(updated))
}

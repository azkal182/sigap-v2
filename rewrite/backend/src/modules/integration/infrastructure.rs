use super::{
    application::{
        CreateApiClientInput, CreateRecipientInput, DispatchReportInput, ToggleRecipientInput,
    },
    domain,
};
use serde_json::{Value, json};
use sqlx::{PgPool, Row};
use uuid::Uuid;

pub enum Outcome<T> {
    Ok(T),
    Unauthorized,
    Forbidden,
    NotFound,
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
        "INSERT INTO integration_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,$4,$5,$6)",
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

async fn has_full_integration_manage(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    actor: Uuid,
) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar(
        r#"SELECT EXISTS(
             SELECT 1 FROM identity_users u
             WHERE u.id = $1 AND u.enabled AND u.all_dormitories
               AND EXISTS(SELECT 1 FROM access_user_groups g WHERE g.user_id = u.id AND g.group_scope = 'PUTRA')
               AND EXISTS(SELECT 1 FROM access_user_groups g WHERE g.user_id = u.id AND g.group_scope = 'PUTRI')
               AND EXISTS(
                 SELECT 1 FROM access_effective_permissions(u.id) ep
                 JOIN access_permissions ap ON ap.id = ep.permission_id
                 WHERE ap.resource = 'integration' AND ap.action = 'manage'
               )
           )"#,
    )
    .bind(actor)
    .fetch_one(&mut **tx)
    .await
}

pub async fn list_clients(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
) -> Result<Outcome<Vec<Value>>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    if !has_full_integration_manage(&mut tx, actor).await? {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "integration.client_list",
            "denied",
            None,
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }
    let rows: Vec<Value> = sqlx::query_scalar(
        r#"SELECT json_build_object(
             'id', id,
             'name', name,
             'tokenPrefix', token_prefix,
             'groupScopes', group_scopes,
             'scopes', scopes,
             'enabled', enabled,
             'revokedAt', CASE WHEN revoked_at IS NULL THEN NULL ELSE to_char(revoked_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END,
             'lastUsedAt', CASE WHEN last_used_at IS NULL THEN NULL ELSE to_char(last_used_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END,
             'createdAt', to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
           ) FROM integration_api_clients ORDER BY created_at DESC, id DESC"#,
    )
    .fetch_all(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO integration_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'integration.client_list','success')",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Outcome::Ok(rows))
}

pub async fn create_client(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    input: &CreateApiClientInput,
) -> Result<Outcome<Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    if !has_full_integration_manage(&mut tx, actor).await? {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "integration.client_create",
            "denied",
            None,
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }

    let id = Uuid::new_v4();
    let (raw_token, prefix, hash) = domain::generate_api_token();
    let mut groups = input.group_scopes.clone();
    groups.sort();
    groups.dedup();
    let mut scopes = input.scopes.clone();
    scopes.sort();
    scopes.dedup();
    let name = input.name.trim().to_string();

    sqlx::query(
        "INSERT INTO integration_api_clients(id,name,token_prefix,token_hash,group_scopes,scopes,created_by_user_id) VALUES($1,$2,$3,$4,$5,$6,$7)",
    )
    .bind(id)
    .bind(&name)
    .bind(&prefix)
    .bind(&hash)
    .bind(&groups)
    .bind(&scopes)
    .bind(actor)
    .execute(&mut *tx)
    .await?;

    let created_at: String = sqlx::query_scalar(
        "SELECT to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') FROM integration_api_clients WHERE id=$1",
    )
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO integration_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'integration.client_create','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Outcome::Ok(json!({
        "client": {
            "id": id,
            "name": name,
            "tokenPrefix": prefix,
            "groupScopes": groups,
            "scopes": scopes,
            "enabled": true,
            "revokedAt": null,
            "lastUsedAt": null,
            "createdAt": created_at
        },
        "token": raw_token
    })))
}

pub async fn revoke_client(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    client_id: Uuid,
) -> Result<Outcome<Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    if !has_full_integration_manage(&mut tx, actor).await? {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "integration.client_revoke",
            "denied",
            Some(client_id),
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }

    let updated: Option<Value> = sqlx::query_scalar(
        r#"UPDATE integration_api_clients
           SET enabled = false, revoked_at = COALESCE(revoked_at, clock_timestamp())
           WHERE id = $1
           RETURNING json_build_object(
             'id', id,
             'name', name,
             'tokenPrefix', token_prefix,
             'groupScopes', group_scopes,
             'scopes', scopes,
             'enabled', enabled,
             'revokedAt', to_char(revoked_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
             'lastUsedAt', CASE WHEN last_used_at IS NULL THEN NULL ELSE to_char(last_used_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END,
             'createdAt', to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
           )"#,
    )
    .bind(client_id)
    .fetch_optional(&mut *tx)
    .await?;

    let Some(row) = updated else {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "integration.client_revoke",
            "denied",
            Some(client_id),
        )
        .await?;
        return Ok(Outcome::NotFound);
    };

    sqlx::query(
        "INSERT INTO integration_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'integration.client_revoke','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(client_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Outcome::Ok(row))
}

pub async fn lookup_student_by_bearer(
    pool: &PgPool,
    bearer_token: &str,
    request: Uuid,
    by_member_id: bool,
    identifier: &str,
) -> Result<Outcome<Value>, sqlx::Error> {
    let token_hash = domain::hash_token(bearer_token);
    let mut tx = pool.begin().await?;

    let client = sqlx::query(
        "SELECT id, group_scopes, scopes FROM integration_api_clients WHERE token_hash = $1 AND enabled = true AND revoked_at IS NULL FOR UPDATE",
    )
    .bind(&token_hash)
    .fetch_optional(&mut *tx)
    .await?;

    let Some(client) = client else {
        tx.rollback().await?;
        audit(
            pool,
            None,
            request,
            "integration.student_lookup",
            "denied",
            None,
        )
        .await?;
        return Ok(Outcome::Unauthorized);
    };

    let client_id: Uuid = client.try_get("id")?;
    let group_scopes: Vec<String> = client.try_get("group_scopes")?;
    let scopes: Vec<String> = client.try_get("scopes")?;

    if !scopes.iter().any(|s| s == "students:read") {
        tx.rollback().await?;
        audit(
            pool,
            None,
            request,
            "integration.student_lookup",
            "denied",
            Some(client_id),
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }

    sqlx::query(
        "UPDATE integration_api_clients SET last_used_at = clock_timestamp() WHERE id = $1",
    )
    .bind(client_id)
    .execute(&mut *tx)
    .await?;

    let query_sql = if by_member_id {
        r#"SELECT s.id, s.nis, s.external_member_id, s.name, s.group_scope, s.status,
                  d.name AS dormitory_name, c.name AS class_name, tr.id AS track_id, tr.name AS track_name
           FROM academic_students s
           LEFT JOIN academic_dormitories d ON d.id = s.dormitory_id
           LEFT JOIN academic_classes c ON c.id = s.class_id
           LEFT JOIN academic_tracks tr ON tr.id = c.track_id
           WHERE s.external_member_id = $1 AND s.group_scope = ANY($2)
             AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = s.id)
           LIMIT 1"#
    } else {
        r#"SELECT s.id, s.nis, s.external_member_id, s.name, s.group_scope, s.status,
                  d.name AS dormitory_name, c.name AS class_name, tr.id AS track_id, tr.name AS track_name
           FROM academic_students s
           LEFT JOIN academic_dormitories d ON d.id = s.dormitory_id
           LEFT JOIN academic_classes c ON c.id = s.class_id
           LEFT JOIN academic_tracks tr ON tr.id = c.track_id
           WHERE s.nis = $1 AND s.group_scope = ANY($2)
             AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = s.id)
           LIMIT 1"#
    };

    let student = sqlx::query(query_sql)
        .bind(identifier.trim())
        .bind(&group_scopes)
        .fetch_optional(&mut *tx)
        .await?;

    let Some(student) = student else {
        tx.rollback().await?;
        audit(
            pool,
            None,
            request,
            "integration.student_lookup",
            "denied",
            Some(client_id),
        )
        .await?;
        return Ok(Outcome::NotFound);
    };

    let student_id: Uuid = student.try_get("id")?;
    let track_id: Option<Uuid> = student.try_get("track_id")?;

    let attendance_summary = if scopes.iter().any(|s| s == "attendance:read") {
        let (p, s, pm, a): (i64, i64, i64, i64) = sqlx::query_as(
            r#"WITH att AS (
                 SELECT status FROM academic_attendance_records WHERE student_id = $1
                 UNION ALL
                 SELECT status FROM academic_legacy_attendance_records WHERE student_id = $1
               )
               SELECT
                 COUNT(*) FILTER (WHERE status='PRESENT'),
                 COUNT(*) FILTER (WHERE status='SICK'),
                 COUNT(*) FILTER (WHERE status='PERMIT'),
                 COUNT(*) FILTER (WHERE status='ABSENT')
               FROM att"#,
        )
        .bind(student_id)
        .fetch_one(&mut *tx)
        .await?;
        Some(json!({ "present": p, "sick": s, "permit": pm, "absent": a }))
    } else {
        None
    };

    let sks_progress = if scopes.iter().any(|s| s == "progress:read") {
        let (passed, total): (i64, i64) = if let Some(tid) = track_id {
            sqlx::query_as(
                r#"SELECT
                     (SELECT COUNT(DISTINCT COALESCE(sv.sks_key, sv.id::text))
                      FROM academic_exam_results er
                      JOIN academic_exam_registrations r ON r.id = er.registration_id
                      JOIN academic_sks_versions sv ON sv.id = r.sks_version_id
                      WHERE r.student_id = $1 AND sv.track_id = $2 AND er.passed = true AND r.status <> 'CANCELLED'),
                     (SELECT COUNT(DISTINCT COALESCE(v.sks_key, v.id::text))
                      FROM academic_sks_versions v WHERE v.track_id = $2 AND v.deleted_at IS NULL)"#,
            )
            .bind(student_id)
            .bind(tid)
            .fetch_one(&mut *tx)
            .await?
        } else {
            (0, 0)
        };
        Some(json!({ "passedSks": passed.min(total), "totalTrackSks": total }))
    } else {
        None
    };

    // Never leak UKS complaint or medical details to external integration consumers!
    let active_status = if scopes.iter().any(|s| s == "permits:read") {
        let (is_out, is_in_uks): (bool, bool) = sqlx::query_as(
            r#"SELECT
                 EXISTS(SELECT 1 FROM security_gate_passes WHERE student_id = $1 AND returned_at IS NULL),
                 EXISTS(SELECT 1 FROM health_visits WHERE student_id = $1 AND returned_at IS NULL)"#,
        )
        .bind(student_id)
        .fetch_one(&mut *tx)
        .await?;
        Some(json!({ "isOutOfDormitory": is_out, "isInHealthUnit": is_in_uks }))
    } else {
        None
    };

    sqlx::query(
        "INSERT INTO integration_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,NULL,$2,'integration.student_lookup','success',$3)",
    )
    .bind(Uuid::new_v4())
    .bind(request)
    .bind(student_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Outcome::Ok(json!({
        "id": student_id,
        "nis": student.try_get::<String, _>("nis")?,
        "memberId": student.try_get::<Option<String>, _>("external_member_id")?,
        "name": student.try_get::<String, _>("name")?,
        "groupScope": student.try_get::<String, _>("group_scope")?,
        "status": student.try_get::<String, _>("status")?,
        "dormitoryName": student.try_get::<Option<String>, _>("dormitory_name")?,
        "className": student.try_get::<Option<String>, _>("class_name")?,
        "trackName": student.try_get::<Option<String>, _>("track_name")?,
        "attendanceSummary": attendance_summary,
        "sksProgress": sks_progress,
        "activeStatus": active_status
    })))
}

pub async fn list_recipients(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
) -> Result<Outcome<Vec<Value>>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    if !has_full_integration_manage(&mut tx, actor).await? {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "integration.recipient_list",
            "denied",
            None,
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }
    let rows = sqlx::query(
        "SELECT id, name, channel, destination, group_scope, active, to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS created_at FROM integration_report_recipients ORDER BY created_at DESC, id DESC",
    )
    .fetch_all(&mut *tx)
    .await?;

    let mut out = Vec::with_capacity(rows.len());
    for r in rows {
        let dest: String = r.try_get("destination")?;
        out.push(json!({
            "id": r.try_get::<Uuid, _>("id")?,
            "name": r.try_get::<String, _>("name")?,
            "channel": r.try_get::<String, _>("channel")?,
            "maskedDestination": domain::mask_destination(&dest),
            "groupScope": r.try_get::<String, _>("group_scope")?,
            "active": r.try_get::<bool, _>("active")?,
            "createdAt": r.try_get::<String, _>("created_at")?
        }));
    }

    sqlx::query(
        "INSERT INTO integration_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'integration.recipient_list','success')",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Outcome::Ok(out))
}

pub async fn create_recipient(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    input: &CreateRecipientInput,
) -> Result<Outcome<Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    if !has_full_integration_manage(&mut tx, actor).await? {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "integration.recipient_create",
            "denied",
            None,
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }
    let id = Uuid::new_v4();
    let name = input.name.trim().to_string();
    let dest = input.destination.trim().to_string();
    sqlx::query(
        "INSERT INTO integration_report_recipients(id,name,channel,destination,group_scope,active,created_by_user_id) VALUES($1,$2,$3,$4,$5,true,$6)",
    )
    .bind(id)
    .bind(&name)
    .bind(&input.channel)
    .bind(&dest)
    .bind(&input.group_scope)
    .bind(actor)
    .execute(&mut *tx)
    .await?;

    let created_at: String = sqlx::query_scalar(
        "SELECT to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') FROM integration_report_recipients WHERE id=$1",
    )
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO integration_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'integration.recipient_create','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Outcome::Ok(json!({
        "id": id,
        "name": name,
        "channel": input.channel,
        "maskedDestination": domain::mask_destination(&dest),
        "groupScope": input.group_scope,
        "active": true,
        "createdAt": created_at
    })))
}

pub async fn toggle_recipient(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    recipient_id: Uuid,
    input: &ToggleRecipientInput,
) -> Result<Outcome<Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    if !has_full_integration_manage(&mut tx, actor).await? {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "integration.recipient_toggle",
            "denied",
            Some(recipient_id),
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }
    let row = sqlx::query(
        "UPDATE integration_report_recipients SET active=$2, updated_at=clock_timestamp() WHERE id=$1 RETURNING id, name, channel, destination, group_scope, active, to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') AS created_at",
    )
    .bind(recipient_id)
    .bind(input.active)
    .fetch_optional(&mut *tx)
    .await?;
    let Some(r) = row else {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "integration.recipient_toggle",
            "denied",
            Some(recipient_id),
        )
        .await?;
        return Ok(Outcome::NotFound);
    };
    let dest: String = r.try_get("destination")?;

    sqlx::query(
        "INSERT INTO integration_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'integration.recipient_toggle','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(recipient_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Outcome::Ok(json!({
        "id": r.try_get::<Uuid, _>("id")?,
        "name": r.try_get::<String, _>("name")?,
        "channel": r.try_get::<String, _>("channel")?,
        "maskedDestination": domain::mask_destination(&dest),
        "groupScope": r.try_get::<String, _>("group_scope")?,
        "active": r.try_get::<bool, _>("active")?,
        "createdAt": r.try_get::<String, _>("created_at")?
    })))
}

pub async fn list_deliveries(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
) -> Result<Outcome<Vec<Value>>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    if !has_full_integration_manage(&mut tx, actor).await? {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "integration.dispatch",
            "denied",
            None,
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }
    let rows: Vec<Value> = sqlx::query_scalar(
        r#"SELECT json_build_object(
             'id', l.id,
             'recipientId', l.recipient_id,
             'recipientName', r.name,
             'reportType', l.report_type,
             'channel', l.channel,
             'mode', l.mode,
             'status', l.status,
             'summary', l.summary,
             'createdAt', to_char(l.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
           )
           FROM integration_delivery_logs l
           JOIN integration_report_recipients r ON r.id = l.recipient_id
           ORDER BY l.created_at DESC, l.id DESC
           LIMIT 100"#,
    )
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Outcome::Ok(rows))
}

pub async fn dispatch_report_dry_run(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    input: &DispatchReportInput,
) -> Result<Outcome<Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    if !has_full_integration_manage(&mut tx, actor).await? {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "integration.dispatch",
            "denied",
            None,
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }
    let recipients = sqlx::query(
        "SELECT id, channel FROM integration_report_recipients WHERE active = true AND ($1::text IS NULL OR channel = $1)",
    )
    .bind(&input.channel)
    .fetch_all(&mut *tx)
    .await?;

    let summary = format!(
        "Simulasi (DRY_RUN) pengiriman laporan {} — gateway eksternal belum diaktifkan.",
        input.report_type
    );
    let mut dispatched = 0i64;
    for r in &recipients {
        let rid: Uuid = r.try_get("id")?;
        let ch: String = r.try_get("channel")?;
        sqlx::query(
            "INSERT INTO integration_delivery_logs(id,recipient_id,report_type,channel,mode,status,summary,triggered_by_user_id) VALUES($1,$2,$3,$4,'DRY_RUN','SIMULATED',$5,$6)",
        )
        .bind(Uuid::new_v4())
        .bind(rid)
        .bind(&input.report_type)
        .bind(&ch)
        .bind(&summary)
        .bind(actor)
        .execute(&mut *tx)
        .await?;
        dispatched += 1;
    }

    sqlx::query(
        "INSERT INTO integration_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'integration.dispatch','success')",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Outcome::Ok(json!({
        "mode": "DRY_RUN",
        "reportType": input.report_type,
        "dispatchedCount": dispatched
    })))
}

pub async fn export_students_csv(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
) -> Result<Outcome<String>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    let permitted: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE ap.resource='student' AND ap.action='view'))",
    )
    .bind(actor)
    .fetch_one(&mut *tx)
    .await?;
    if !permitted {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "integration.export_csv",
            "denied",
            None,
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }

    let rows = sqlx::query(
        r#"SELECT s.nis, COALESCE(s.external_member_id, '') AS external_member_id, s.name, s.group_scope, s.status,
                  COALESCE(d.name, '') AS dormitory_name, COALESCE(c.name, '') AS class_name
           FROM academic_students s
           LEFT JOIN academic_dormitories d ON d.id = s.dormitory_id
           LEFT JOIN academic_classes c ON c.id = s.class_id
           WHERE s.status = 'ACTIVE'
             AND s.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
             AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = s.id)
           ORDER BY d.name ASC, c.name ASC, s.name ASC"#,
    )
    .bind(actor)
    .fetch_all(&mut *tx)
    .await?;

    let mut csv = String::from("NIS,ID_Anggota,Nama,Kelompok,Status,Asrama,Kelas\r\n");
    for r in rows {
        let nis: String = r.try_get("nis")?;
        let mid: String = r.try_get("external_member_id")?;
        let name: String = r.try_get("name")?;
        let grp: String = r.try_get("group_scope")?;
        let st: String = r.try_get("status")?;
        let dorm: String = r.try_get("dormitory_name")?;
        let cls: String = r.try_get("class_name")?;
        csv.push_str(&format!(
            "{},{},{},{},{},{},{}\r\n",
            domain::csv_cell(&nis),
            domain::csv_cell(&mid),
            domain::csv_cell(&name),
            domain::csv_cell(&grp),
            domain::csv_cell(&st),
            domain::csv_cell(&dorm),
            domain::csv_cell(&cls),
        ));
    }

    sqlx::query(
        "INSERT INTO integration_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'integration.export_csv','success')",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Outcome::Ok(csv))
}

pub async fn export_classes_csv(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
) -> Result<Outcome<String>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    let permitted: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE ap.resource IN ('dormitory', 'student') AND ap.action='view'))",
    )
    .bind(actor)
    .fetch_one(&mut *tx)
    .await?;
    if !permitted {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "integration.export_csv",
            "denied",
            None,
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }

    let rows = sqlx::query(
        r#"SELECT c.name AS class_name, d.name AS dormitory_name, d.group_scope, tr.name AS track_name,
                  COALESCE(ht.name, '') AS homeroom_name,
                  (SELECT COUNT(*) FROM academic_students s WHERE s.class_id = c.id AND s.status = 'ACTIVE' AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = s.id)) AS student_count
           FROM academic_classes c
           JOIN academic_dormitories d ON d.id = c.dormitory_id
           JOIN academic_tracks tr ON tr.id = c.track_id
           LEFT JOIN academic_class_homeroom_assignments ha ON ha.class_id = c.id AND ha.valid_to IS NULL
           LEFT JOIN academic_teachers ht ON ht.id = ha.teacher_id
           WHERE c.active = true
             AND c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
           ORDER BY d.name ASC, c.name ASC"#,
    )
    .bind(actor)
    .fetch_all(&mut *tx)
    .await?;

    let mut csv = String::from("Kelas,Asrama,Kelompok,Fan,Wali_Kelas,Jumlah_Santri\r\n");
    for r in rows {
        let cls: String = r.try_get("class_name")?;
        let dorm: String = r.try_get("dormitory_name")?;
        let grp: String = r.try_get("group_scope")?;
        let tr: String = r.try_get("track_name")?;
        let hr: String = r.try_get("homeroom_name")?;
        let cnt: i64 = r.try_get("student_count")?;
        csv.push_str(&format!(
            "{},{},{},{},{},{}\r\n",
            domain::csv_cell(&cls),
            domain::csv_cell(&dorm),
            domain::csv_cell(&grp),
            domain::csv_cell(&tr),
            domain::csv_cell(&hr),
            cnt,
        ));
    }

    sqlx::query(
        "INSERT INTO integration_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'integration.export_csv','success')",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Outcome::Ok(csv))
}

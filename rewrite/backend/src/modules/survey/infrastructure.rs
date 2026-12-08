use super::{
    application::{ValidatedCreatePeriod, ValidatedPublicSubmit},
    domain::{self, StoredResponse},
};
use serde_json::{Value, json};
use sqlx::{PgPool, Row};
use uuid::Uuid;

pub enum Outcome<T> {
    Ok(T),
    Forbidden,
    NotFound,
    BadRequest(&'static str),
    Conflict(&'static str),
}

async fn audit(
    pool: &PgPool,
    actor: Option<Uuid>,
    request: Uuid,
    action: &str,
    outcome: &str,
    target_id: Option<Uuid>,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "INSERT INTO survey_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,$4,$5,$6)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(action)
    .bind(outcome)
    .bind(target_id)
    .execute(pool)
    .await?;
    Ok(())
}

async fn has_survey_manage(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    actor: Uuid,
    require_full_scope: bool,
) -> Result<bool, sqlx::Error> {
    if require_full_scope {
        sqlx::query_scalar(
            r#"SELECT EXISTS(
                 SELECT 1 FROM identity_users u
                 WHERE u.id = $1 AND u.enabled
                   AND EXISTS(
                     SELECT 1 FROM access_permissions p
                     WHERE p.resource = 'survey' AND p.action = 'manage'
                       AND p.id IN (SELECT permission_id FROM access_effective_permissions(u.id))
                   )
                   AND (SELECT count(*) FROM access_user_groups g WHERE g.user_id = u.id AND g.group_scope IN ('PUTRA','PUTRI')) = 2
               )"#,
        )
        .bind(actor)
        .fetch_one(&mut **tx)
        .await
    } else {
        sqlx::query_scalar(
            r#"SELECT EXISTS(
                 SELECT 1 FROM identity_users u
                 WHERE u.id = $1 AND u.enabled
                   AND EXISTS(
                     SELECT 1 FROM access_permissions p
                     WHERE p.resource = 'survey' AND p.action = 'manage'
                       AND p.id IN (SELECT permission_id FROM access_effective_permissions(u.id))
                   )
               )"#,
        )
        .bind(actor)
        .fetch_one(&mut **tx)
        .await
    }
}

fn is_unique_violation(err: &sqlx::Error) -> bool {
    if let sqlx::Error::Database(db_err) = err {
        return db_err.code().as_deref() == Some("23505");
    }
    false
}

pub async fn list_periods(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
) -> Result<Outcome<Vec<Value>>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    if !has_survey_manage(&mut tx, actor, false).await? {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "survey.period_list",
            "denied",
            None,
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }

    let rows = sqlx::query(
        r#"SELECT p.id, p.name, p.is_active, p.template,
                  CASE WHEN p.starts_at IS NULL THEN NULL ELSE to_char(p.starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END AS starts_at,
                  CASE WHEN p.ends_at IS NULL THEN NULL ELSE to_char(p.ends_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END AS ends_at,
                  (SELECT count(*) FROM survey_responses r
                   JOIN academic_students s ON s.id = r.student_id
                   WHERE r.period_id = p.id
                     AND s.dormitory_id IN (SELECT dormitory_id FROM access_effective_dormitories($1))) AS response_count,
                  to_char(p.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
           FROM survey_periods p
           ORDER BY p.is_active DESC, p.created_at DESC"#,
    )
    .bind(actor)
    .fetch_all(&mut *tx)
    .await?;

    let items: Vec<Value> = rows
        .into_iter()
        .map(|r| {
            Ok(json!({
                "id": r.try_get::<Uuid, _>("id")?,
                "name": r.try_get::<String, _>("name")?,
                "startsAt": r.try_get::<Option<String>, _>("starts_at")?,
                "endsAt": r.try_get::<Option<String>, _>("ends_at")?,
                "isActive": r.try_get::<bool, _>("is_active")?,
                "template": r.try_get::<Value, _>("template")?,
                "responseCount": r.try_get::<i64, _>("response_count")?,
                "createdAt": r.try_get::<String, _>("created_at")?
            }))
        })
        .collect::<Result<_, sqlx::Error>>()?;

    sqlx::query(
        "INSERT INTO survey_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'survey.period_list','success')",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Outcome::Ok(items))
}

pub async fn create_period(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    input: &ValidatedCreatePeriod,
) -> Result<Outcome<Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    if !has_survey_manage(&mut tx, actor, true).await? {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "survey.period_create",
            "denied",
            None,
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }

    let id = Uuid::new_v4();
    let res = sqlx::query(
        r#"INSERT INTO survey_periods(id, name, starts_at, ends_at, is_active, template, created_by_user_id)
           VALUES($1, $2, $3::timestamptz, $4::timestamptz, false, $5, $6)
           RETURNING
             CASE WHEN starts_at IS NULL THEN NULL ELSE to_char(starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END AS starts_at,
             CASE WHEN ends_at IS NULL THEN NULL ELSE to_char(ends_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END AS ends_at,
             to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at"#,
    )
    .bind(id)
    .bind(&input.name)
    .bind(&input.starts_at)
    .bind(&input.ends_at)
    .bind(&input.template)
    .bind(actor)
    .fetch_one(&mut *tx)
    .await;

    let row = match res {
        Ok(r) => r,
        Err(sqlx::Error::Database(db_err))
            if matches!(db_err.code().as_deref(), Some("22007") | Some("23514")) =>
        {
            tx.rollback().await?;
            return Ok(Outcome::BadRequest(
                "Rentang waktu periode survei tidak valid (endsAt harus setelah startsAt).",
            ));
        }
        Err(err) => return Err(err),
    };

    sqlx::query(
        "INSERT INTO survey_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'survey.period_create','success',$4)",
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
        "name": input.name,
        "startsAt": row.try_get::<Option<String>, _>("starts_at")?,
        "endsAt": row.try_get::<Option<String>, _>("ends_at")?,
        "isActive": false,
        "template": input.template,
        "responseCount": 0,
        "createdAt": row.try_get::<String, _>("created_at")?
    })))
}

pub async fn activate_period(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    period_id: Uuid,
) -> Result<Outcome<Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    if !has_survey_manage(&mut tx, actor, true).await? {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "survey.period_activate",
            "denied",
            Some(period_id),
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }

    let exists: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM survey_periods WHERE id = $1)")
            .bind(period_id)
            .fetch_one(&mut *tx)
            .await?;
    if !exists {
        tx.rollback().await?;
        return Ok(Outcome::NotFound);
    }

    sqlx::query("UPDATE survey_periods SET is_active = false, updated_at = clock_timestamp() WHERE is_active = true")
        .execute(&mut *tx)
        .await?;

    let row = sqlx::query(
        r#"UPDATE survey_periods
           SET is_active = true, updated_at = clock_timestamp()
           WHERE id = $1
           RETURNING id, name, is_active, template,
             CASE WHEN starts_at IS NULL THEN NULL ELSE to_char(starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END AS starts_at,
             CASE WHEN ends_at IS NULL THEN NULL ELSE to_char(ends_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END AS ends_at,
             (SELECT count(*) FROM survey_responses r
              JOIN academic_students s ON s.id = r.student_id
              WHERE r.period_id = survey_periods.id
                AND s.dormitory_id IN (SELECT dormitory_id FROM access_effective_dormitories($2))) AS response_count,
             to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at"#,
    )
    .bind(period_id)
    .bind(actor)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO survey_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'survey.period_activate','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(period_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Outcome::Ok(json!({
        "id": row.try_get::<Uuid, _>("id")?,
        "name": row.try_get::<String, _>("name")?,
        "startsAt": row.try_get::<Option<String>, _>("starts_at")?,
        "endsAt": row.try_get::<Option<String>, _>("ends_at")?,
        "isActive": row.try_get::<bool, _>("is_active")?,
        "template": row.try_get::<Value, _>("template")?,
        "responseCount": row.try_get::<i64, _>("response_count")?,
        "createdAt": row.try_get::<String, _>("created_at")?
    })))
}

async fn load_period_responses_in_tx(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    actor: Uuid,
    period_id: Uuid,
) -> Result<Option<(String, Value, Vec<StoredResponse>)>, sqlx::Error> {
    let period = sqlx::query("SELECT name, template FROM survey_periods WHERE id = $1")
        .bind(period_id)
        .fetch_optional(&mut **tx)
        .await?;
    let Some(period) = period else {
        return Ok(None);
    };
    let name: String = period.try_get("name")?;
    let template: Value = period.try_get("template")?;

    let rows = sqlx::query(
        r#"SELECT r.id, s.nis AS student_nis, s.name AS student_name,
                  d.name AS dormitory_name, r.answers, r.avg_score, r.source,
                  to_char(r.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
           FROM survey_responses r
           JOIN academic_students s ON s.id = r.student_id
           LEFT JOIN academic_dormitories d ON d.id = s.dormitory_id
           WHERE r.period_id = $1
             AND s.dormitory_id IN (SELECT dormitory_id FROM access_effective_dormitories($2))
             AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = s.id)
           ORDER BY r.created_at DESC"#,
    )
    .bind(period_id)
    .bind(actor)
    .fetch_all(&mut **tx)
    .await?;

    let mut responses = Vec::with_capacity(rows.len());
    for r in rows {
        responses.push(StoredResponse {
            id: r.try_get::<Uuid, _>("id")?.to_string(),
            student_nis: r.try_get("student_nis")?,
            student_name: r.try_get("student_name")?,
            dormitory_name: r.try_get("dormitory_name")?,
            answers: r.try_get("answers")?,
            avg_score: r.try_get("avg_score")?,
            source: r.try_get("source")?,
            created_at: r.try_get("created_at")?,
        });
    }
    Ok(Some((name, template, responses)))
}

pub async fn period_stats(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    period_id: Uuid,
) -> Result<Outcome<Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    if !has_survey_manage(&mut tx, actor, false).await? {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "survey.period_stats",
            "denied",
            Some(period_id),
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }

    let Some((name, template, responses)) =
        load_period_responses_in_tx(&mut tx, actor, period_id).await?
    else {
        tx.rollback().await?;
        return Ok(Outcome::NotFound);
    };

    let stats = domain::compute_period_stats(&template, &responses);

    sqlx::query(
        "INSERT INTO survey_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'survey.period_stats','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(period_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Outcome::Ok(json!({
        "periodId": period_id,
        "periodName": name,
        "totalResponses": stats["totalResponses"],
        "overallRatingMean": stats["overallRatingMean"],
        "storedAvgScoreMean": stats["storedAvgScoreMean"],
        "ratingFields": stats["ratingFields"],
        "npsFields": stats["npsFields"],
        "comments": stats["comments"]
    })))
}

pub async fn export_comments_csv(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    period_id: Uuid,
) -> Result<Outcome<String>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    if !has_survey_manage(&mut tx, actor, false).await? {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "survey.period_comments_export",
            "denied",
            Some(period_id),
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }

    let Some((_name, template, responses)) =
        load_period_responses_in_tx(&mut tx, actor, period_id).await?
    else {
        tx.rollback().await?;
        return Ok(Outcome::NotFound);
    };

    let stats = domain::compute_period_stats(&template, &responses);
    let mut csv = String::from("Tanggal,NIS,Nama_Santri,Asrama,Pertanyaan,Komentar,Sumber\r\n");
    if let Some(comments) = stats.get("comments").and_then(Value::as_array) {
        for c in comments {
            csv.push_str(&format!(
                "{},{},{},{},{},{},{}\r\n",
                domain::csv_cell(c.get("createdAt").and_then(Value::as_str).unwrap_or("")),
                domain::csv_cell(c.get("studentNis").and_then(Value::as_str).unwrap_or("")),
                domain::csv_cell(c.get("studentName").and_then(Value::as_str).unwrap_or("")),
                domain::csv_cell(c.get("dormitoryName").and_then(Value::as_str).unwrap_or("")),
                domain::csv_cell(c.get("fieldLabel").and_then(Value::as_str).unwrap_or("")),
                domain::csv_cell(c.get("text").and_then(Value::as_str).unwrap_or("")),
                domain::csv_cell(c.get("source").and_then(Value::as_str).unwrap_or("")),
            ));
        }
    }

    sqlx::query(
        "INSERT INTO survey_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'survey.period_comments_export','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(period_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Outcome::Ok(csv))
}

pub async fn public_active_period(pool: &PgPool) -> Result<Option<Value>, sqlx::Error> {
    let row = sqlx::query(
        r#"SELECT id, name, template,
                  CASE WHEN starts_at IS NULL THEN NULL ELSE to_char(starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END AS starts_at,
                  CASE WHEN ends_at IS NULL THEN NULL ELSE to_char(ends_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END AS ends_at
           FROM survey_periods
           WHERE is_active = true
             AND (starts_at IS NULL OR now() >= starts_at)
             AND (ends_at IS NULL OR now() <= ends_at)
           LIMIT 1"#,
    )
    .fetch_optional(pool)
    .await?;

    let Some(r) = row else {
        return Ok(None);
    };

    Ok(Some(json!({
        "id": r.try_get::<Uuid, _>("id")?,
        "name": r.try_get::<String, _>("name")?,
        "startsAt": r.try_get::<Option<String>, _>("starts_at")?,
        "endsAt": r.try_get::<Option<String>, _>("ends_at")?,
        "template": r.try_get::<Value, _>("template")?
    })))
}

pub async fn public_lookup_student(
    pool: &PgPool,
    nis: &str,
) -> Result<Outcome<Value>, sqlx::Error> {
    let active_period_id: Option<Uuid> = sqlx::query_scalar(
        r#"SELECT id FROM survey_periods
           WHERE is_active = true
             AND (starts_at IS NULL OR now() >= starts_at)
             AND (ends_at IS NULL OR now() <= ends_at)
           LIMIT 1"#,
    )
    .fetch_optional(pool)
    .await?;
    let Some(period_id) = active_period_id else {
        return Ok(Outcome::NotFound);
    };

    let row = sqlx::query(
        r#"SELECT s.id, s.nis, s.name, d.name AS dormitory_name,
                  EXISTS(SELECT 1 FROM survey_responses r WHERE r.period_id = $2 AND r.student_id = s.id) AS already_submitted
           FROM academic_students s
           LEFT JOIN academic_dormitories d ON d.id = s.dormitory_id
           WHERE s.nis = $1 AND s.status = 'ACTIVE'
             AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = s.id)
           LIMIT 1"#,
    )
    .bind(nis)
    .bind(period_id)
    .fetch_optional(pool)
    .await?;

    let Some(r) = row else {
        return Ok(Outcome::NotFound);
    };

    Ok(Outcome::Ok(json!({
        "studentId": r.try_get::<Uuid, _>("id")?,
        "nis": r.try_get::<String, _>("nis")?,
        "name": r.try_get::<String, _>("name")?,
        "dormitoryName": r.try_get::<Option<String>, _>("dormitory_name")?,
        "alreadySubmitted": r.try_get::<bool, _>("already_submitted")?
    })))
}

pub async fn public_submit_response(
    pool: &PgPool,
    request: Uuid,
    period_id: Uuid,
    input: &ValidatedPublicSubmit,
) -> Result<Outcome<Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let period = sqlx::query(
        r#"SELECT id, is_active, template,
                  (starts_at IS NULL OR now() >= starts_at) AND (ends_at IS NULL OR now() <= ends_at) AS in_window
           FROM survey_periods
           WHERE id = $1"#,
    )
    .bind(period_id)
    .fetch_optional(&mut *tx)
    .await?;

    let Some(period) = period else {
        tx.rollback().await?;
        return Ok(Outcome::NotFound);
    };
    let is_active: bool = period.try_get("is_active")?;
    let in_window: bool = period.try_get("in_window")?;
    if !is_active || !in_window {
        tx.rollback().await?;
        return Ok(Outcome::Conflict("Periode survei ini tidak sedang aktif."));
    }
    let template: Value = period.try_get("template")?;

    let (avg_score, nps) = match domain::validate_and_score_answers(&template, &input.answers) {
        Ok(v) => v,
        Err(msg) => {
            tx.rollback().await?;
            return Ok(Outcome::BadRequest(msg));
        }
    };

    let student_id: Option<Uuid> = sqlx::query_scalar(
        r#"SELECT s.id FROM academic_students s
           WHERE s.nis = $1 AND s.status = 'ACTIVE'
             AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = s.id)
           LIMIT 1"#,
    )
    .bind(&input.nis)
    .fetch_optional(&mut *tx)
    .await?;

    let Some(student_id) = student_id else {
        tx.rollback().await?;
        return Ok(Outcome::NotFound);
    };

    let id = Uuid::new_v4();
    let res = sqlx::query(
        r#"INSERT INTO survey_responses(id, period_id, student_id, answers, avg_score, nps, source)
           VALUES($1, $2, $3, $4, $5, $6, 'OPERATIONAL')
           RETURNING to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at"#,
    )
    .bind(id)
    .bind(period_id)
    .bind(student_id)
    .bind(&input.answers)
    .bind(avg_score)
    .bind(nps)
    .fetch_one(&mut *tx)
    .await;

    let row = match res {
        Ok(r) => r,
        Err(err) if is_unique_violation(&err) => {
            tx.rollback().await?;
            return Ok(Outcome::Conflict(
                "Santri dengan NIS ini sudah mengisi survei pada periode aktif.",
            ));
        }
        Err(err) => return Err(err),
    };

    sqlx::query(
        "INSERT INTO survey_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,NULL,$2,'survey.public_submit','success',$3)",
    )
    .bind(Uuid::new_v4())
    .bind(request)
    .bind(id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Outcome::Ok(json!({
        "id": id,
        "periodId": period_id,
        "avgScore": avg_score,
        "nps": nps,
        "createdAt": row.try_get::<String, _>("created_at")?
    })))
}

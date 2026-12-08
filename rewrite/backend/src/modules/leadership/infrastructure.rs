use super::application::{
    ValidatedAssignmentQuery, ValidatedCreateAssignment, ValidatedGroup, ValidatedTerm,
};
use serde_json::{Value, json};
use sqlx::{PgPool, Row};
use uuid::Uuid;

pub enum Outcome<T> {
    Ok(T),
    Forbidden,
    NotFound,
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
        "INSERT INTO leadership_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,$4,$5,$6)",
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

async fn has_any_permission(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    actor: Uuid,
    pairs: &[(&str, &str)],
) -> Result<bool, sqlx::Error> {
    let resources: Vec<&str> = pairs.iter().map(|(r, _)| *r).collect();
    let actions: Vec<&str> = pairs.iter().map(|(_, a)| *a).collect();
    sqlx::query_scalar(
        r#"SELECT EXISTS(
             SELECT 1 FROM identity_users u
             WHERE u.id = $1 AND u.enabled
               AND EXISTS(
                 SELECT 1 FROM access_permissions p
                 JOIN unnest($2::text[], $3::text[]) AS req(res, act)
                   ON p.resource = req.res AND p.action = req.act
                 WHERE p.id IN (SELECT permission_id FROM access_effective_permissions(u.id))
               )
           )"#,
    )
    .bind(actor)
    .bind(&resources)
    .bind(&actions)
    .fetch_one(&mut **tx)
    .await
}

fn is_unique_violation(err: &sqlx::Error) -> Option<&str> {
    if let sqlx::Error::Database(db_err) = err
        && db_err.code().as_deref() == Some("23505")
    {
        return db_err.constraint();
    }
    None
}

pub async fn list_groups(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
) -> Result<Outcome<Vec<Value>>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    if !has_any_permission(
        &mut tx,
        actor,
        &[("leadership", "view"), ("leadership.list", "view")],
    )
    .await?
    {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "leadership.group_list",
            "denied",
            None,
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }

    let rows = sqlx::query(
        r#"SELECT g.id, g.name, g.description,
                  (SELECT count(*) FROM leadership_assignments a
                   JOIN academic_students s ON s.id = a.student_id
                   WHERE a.group_id = g.id
                     AND s.dormitory_id IN (SELECT dormitory_id FROM access_effective_dormitories($1))) AS assignment_count,
                  to_char(g.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
           FROM leadership_groups g
           ORDER BY g.name ASC"#,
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
                "description": r.try_get::<Option<String>, _>("description")?,
                "assignmentCount": r.try_get::<i64, _>("assignment_count")?,
                "createdAt": r.try_get::<String, _>("created_at")?
            }))
        })
        .collect::<Result<_, sqlx::Error>>()?;

    sqlx::query(
        "INSERT INTO leadership_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'leadership.group_list','success')",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Outcome::Ok(items))
}

pub async fn create_group(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    input: &ValidatedGroup,
) -> Result<Outcome<Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    if !has_any_permission(&mut tx, actor, &[("leadership.list", "create")]).await? {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "leadership.group_create",
            "denied",
            None,
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }

    let id = Uuid::new_v4();
    let res = sqlx::query(
        r#"INSERT INTO leadership_groups(id, name, description)
           VALUES($1, $2, $3)
           RETURNING to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at"#,
    )
    .bind(id)
    .bind(&input.name)
    .bind(&input.description)
    .fetch_one(&mut *tx)
    .await;

    let row = match res {
        Ok(r) => r,
        Err(err) if is_unique_violation(&err).is_some() => {
            tx.rollback().await?;
            return Ok(Outcome::Conflict("Nama kepengurusan sudah digunakan."));
        }
        Err(err) => return Err(err),
    };

    sqlx::query(
        "INSERT INTO leadership_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'leadership.group_create','success',$4)",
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
        "description": input.description,
        "assignmentCount": 0,
        "createdAt": row.try_get::<String, _>("created_at")?
    })))
}

pub async fn update_group(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    group_id: Uuid,
    input: &ValidatedGroup,
) -> Result<Outcome<Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    if !has_any_permission(
        &mut tx,
        actor,
        &[("leadership.list", "update"), ("leadership.list", "edit")],
    )
    .await?
    {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "leadership.group_update",
            "denied",
            Some(group_id),
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }

    let res = sqlx::query(
        r#"UPDATE leadership_groups
           SET name = $2, description = $3, updated_at = clock_timestamp()
           WHERE id = $1
           RETURNING id, name, description,
             (SELECT count(*) FROM leadership_assignments a
              JOIN academic_students s ON s.id = a.student_id
              WHERE a.group_id = leadership_groups.id
                AND s.dormitory_id IN (SELECT dormitory_id FROM access_effective_dormitories($4))) AS assignment_count,
             to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at"#,
    )
    .bind(group_id)
    .bind(&input.name)
    .bind(&input.description)
    .bind(actor)
    .fetch_optional(&mut *tx)
    .await;

    let row = match res {
        Ok(Some(r)) => r,
        Ok(None) => {
            tx.rollback().await?;
            return Ok(Outcome::NotFound);
        }
        Err(err) if is_unique_violation(&err).is_some() => {
            tx.rollback().await?;
            return Ok(Outcome::Conflict("Nama kepengurusan sudah digunakan."));
        }
        Err(err) => return Err(err),
    };

    sqlx::query(
        "INSERT INTO leadership_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'leadership.group_update','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(group_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Outcome::Ok(json!({
        "id": row.try_get::<Uuid, _>("id")?,
        "name": row.try_get::<String, _>("name")?,
        "description": row.try_get::<Option<String>, _>("description")?,
        "assignmentCount": row.try_get::<i64, _>("assignment_count")?,
        "createdAt": row.try_get::<String, _>("created_at")?
    })))
}

pub async fn list_terms(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
) -> Result<Outcome<Vec<Value>>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    if !has_any_permission(
        &mut tx,
        actor,
        &[("leadership", "view"), ("leadership.term", "view")],
    )
    .await?
    {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "leadership.term_list",
            "denied",
            None,
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }

    let rows = sqlx::query(
        r#"SELECT t.id, t.name,
                  to_char(t.start_date, 'YYYY-MM-DD') AS start_date,
                  to_char(t.end_date, 'YYYY-MM-DD') AS end_date,
                  ((now() AT TIME ZONE 'Asia/Jakarta')::date BETWEEN t.start_date AND t.end_date) AS is_current,
                  (SELECT count(*) FROM leadership_assignments a
                   JOIN academic_students s ON s.id = a.student_id
                   WHERE a.term_id = t.id
                     AND s.dormitory_id IN (SELECT dormitory_id FROM access_effective_dormitories($1))) AS assignment_count,
                  to_char(t.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
           FROM leadership_terms t
           ORDER BY t.start_date DESC, t.name DESC"#,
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
                "startDate": r.try_get::<String, _>("start_date")?,
                "endDate": r.try_get::<String, _>("end_date")?,
                "isCurrent": r.try_get::<bool, _>("is_current")?,
                "assignmentCount": r.try_get::<i64, _>("assignment_count")?,
                "createdAt": r.try_get::<String, _>("created_at")?
            }))
        })
        .collect::<Result<_, sqlx::Error>>()?;

    sqlx::query(
        "INSERT INTO leadership_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'leadership.term_list','success')",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Outcome::Ok(items))
}

pub async fn create_term(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    input: &ValidatedTerm,
) -> Result<Outcome<Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    if !has_any_permission(&mut tx, actor, &[("leadership.term", "create")]).await? {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "leadership.term_create",
            "denied",
            None,
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }

    let id = Uuid::new_v4();
    let res = sqlx::query(
        r#"INSERT INTO leadership_terms(id, name, start_date, end_date)
           VALUES($1, $2, $3::date, $4::date)
           RETURNING
             to_char(start_date, 'YYYY-MM-DD') AS start_date,
             to_char(end_date, 'YYYY-MM-DD') AS end_date,
             ((now() AT TIME ZONE 'Asia/Jakarta')::date BETWEEN start_date AND end_date) AS is_current,
             to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at"#,
    )
    .bind(id)
    .bind(&input.name)
    .bind(&input.start_date)
    .bind(&input.end_date)
    .fetch_one(&mut *tx)
    .await;

    let row = match res {
        Ok(r) => r,
        Err(err) if is_unique_violation(&err).is_some() => {
            tx.rollback().await?;
            return Ok(Outcome::Conflict(
                "Nama periode kepengurusan sudah digunakan.",
            ));
        }
        Err(err) => return Err(err),
    };

    sqlx::query(
        "INSERT INTO leadership_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'leadership.term_create','success',$4)",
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
        "startDate": row.try_get::<String, _>("start_date")?,
        "endDate": row.try_get::<String, _>("end_date")?,
        "isCurrent": row.try_get::<bool, _>("is_current")?,
        "assignmentCount": 0,
        "createdAt": row.try_get::<String, _>("created_at")?
    })))
}

pub async fn update_term(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    term_id: Uuid,
    input: &ValidatedTerm,
) -> Result<Outcome<Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    if !has_any_permission(
        &mut tx,
        actor,
        &[("leadership.term", "update"), ("leadership.term", "edit")],
    )
    .await?
    {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "leadership.term_update",
            "denied",
            Some(term_id),
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }

    let res = sqlx::query(
        r#"UPDATE leadership_terms
           SET name = $2, start_date = $3::date, end_date = $4::date, updated_at = clock_timestamp()
           WHERE id = $1
           RETURNING id, name,
             to_char(start_date, 'YYYY-MM-DD') AS start_date,
             to_char(end_date, 'YYYY-MM-DD') AS end_date,
             ((now() AT TIME ZONE 'Asia/Jakarta')::date BETWEEN start_date AND end_date) AS is_current,
             (SELECT count(*) FROM leadership_assignments a
              JOIN academic_students s ON s.id = a.student_id
              WHERE a.term_id = leadership_terms.id
                AND s.dormitory_id IN (SELECT dormitory_id FROM access_effective_dormitories($5))) AS assignment_count,
             to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at"#,
    )
    .bind(term_id)
    .bind(&input.name)
    .bind(&input.start_date)
    .bind(&input.end_date)
    .bind(actor)
    .fetch_optional(&mut *tx)
    .await;

    let row = match res {
        Ok(Some(r)) => r,
        Ok(None) => {
            tx.rollback().await?;
            return Ok(Outcome::NotFound);
        }
        Err(err) if is_unique_violation(&err).is_some() => {
            tx.rollback().await?;
            return Ok(Outcome::Conflict(
                "Nama periode kepengurusan sudah digunakan.",
            ));
        }
        Err(err) => return Err(err),
    };

    sqlx::query(
        "INSERT INTO leadership_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'leadership.term_update','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(term_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Outcome::Ok(json!({
        "id": row.try_get::<Uuid, _>("id")?,
        "name": row.try_get::<String, _>("name")?,
        "startDate": row.try_get::<String, _>("start_date")?,
        "endDate": row.try_get::<String, _>("end_date")?,
        "isCurrent": row.try_get::<bool, _>("is_current")?,
        "assignmentCount": row.try_get::<i64, _>("assignment_count")?,
        "createdAt": row.try_get::<String, _>("created_at")?
    })))
}

pub async fn list_assignments(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    q: &ValidatedAssignmentQuery,
) -> Result<Outcome<(Vec<Value>, i64)>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    if !has_any_permission(
        &mut tx,
        actor,
        &[("leadership", "view"), ("leadership.list", "view")],
    )
    .await?
    {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "leadership.assignment_list",
            "denied",
            None,
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }

    let search_pattern = q.search.as_ref().map(|s| format!("%{s}%"));

    let total: i64 = sqlx::query_scalar(
        r#"SELECT count(*)
           FROM leadership_assignments a
           JOIN academic_students s ON s.id = a.student_id
           WHERE s.dormitory_id IN (SELECT dormitory_id FROM access_effective_dormitories($1))
             AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = s.id)
             AND ($2::uuid IS NULL OR a.term_id = $2)
             AND ($3::uuid IS NULL OR a.group_id = $3)
             AND ($4::text IS NULL OR a.role = $4)
             AND ($5::text IS NULL OR s.name ILIKE $5 OR s.nis ILIKE $5)"#,
    )
    .bind(actor)
    .bind(q.term_id)
    .bind(q.group_id)
    .bind(&q.role)
    .bind(&search_pattern)
    .fetch_one(&mut *tx)
    .await?;

    let rows = sqlx::query(
        r#"SELECT a.id, a.group_id, g.name AS group_name,
                  a.term_id, t.name AS term_name,
                  a.student_id, s.nis AS student_nis, s.name AS student_name, s.group_scope,
                  d.name AS dormitory_name,
                  a.role, a.notes, a.source,
                  to_char(a.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
           FROM leadership_assignments a
           JOIN leadership_groups g ON g.id = a.group_id
           JOIN leadership_terms t ON t.id = a.term_id
           JOIN academic_students s ON s.id = a.student_id
           LEFT JOIN academic_dormitories d ON d.id = s.dormitory_id
           WHERE s.dormitory_id IN (SELECT dormitory_id FROM access_effective_dormitories($1))
             AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = s.id)
             AND ($2::uuid IS NULL OR a.term_id = $2)
             AND ($3::uuid IS NULL OR a.group_id = $3)
             AND ($4::text IS NULL OR a.role = $4)
             AND ($5::text IS NULL OR s.name ILIKE $5 OR s.nis ILIKE $5)
           ORDER BY t.start_date DESC, g.name ASC,
                    CASE WHEN a.role = 'CHAIRMAN' THEN 0 ELSE 1 END ASC,
                    s.name ASC
           LIMIT $6 OFFSET $7"#,
    )
    .bind(actor)
    .bind(q.term_id)
    .bind(q.group_id)
    .bind(&q.role)
    .bind(&search_pattern)
    .bind(q.limit)
    .bind(q.offset)
    .fetch_all(&mut *tx)
    .await?;

    let items: Vec<Value> = rows
        .into_iter()
        .map(|r| {
            Ok(json!({
                "id": r.try_get::<Uuid, _>("id")?,
                "groupId": r.try_get::<Uuid, _>("group_id")?,
                "groupName": r.try_get::<String, _>("group_name")?,
                "termId": r.try_get::<Uuid, _>("term_id")?,
                "termName": r.try_get::<String, _>("term_name")?,
                "studentId": r.try_get::<Uuid, _>("student_id")?,
                "studentNis": r.try_get::<String, _>("student_nis")?,
                "studentName": r.try_get::<String, _>("student_name")?,
                "groupScope": r.try_get::<String, _>("group_scope")?,
                "dormitoryName": r.try_get::<Option<String>, _>("dormitory_name")?,
                "role": r.try_get::<String, _>("role")?,
                "notes": r.try_get::<Option<String>, _>("notes")?,
                "source": r.try_get::<String, _>("source")?,
                "createdAt": r.try_get::<String, _>("created_at")?
            }))
        })
        .collect::<Result<_, sqlx::Error>>()?;

    sqlx::query(
        "INSERT INTO leadership_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'leadership.assignment_list','success')",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Outcome::Ok((items, total)))
}

pub async fn create_assignment(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    input: &ValidatedCreateAssignment,
) -> Result<Outcome<Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    if !has_any_permission(&mut tx, actor, &[("leadership.list", "create")]).await? {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "leadership.assignment_create",
            "denied",
            None,
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }

    // Verify group & term exist
    let group_name: Option<String> =
        sqlx::query_scalar("SELECT name FROM leadership_groups WHERE id = $1")
            .bind(input.group_id)
            .fetch_optional(&mut *tx)
            .await?;
    let Some(group_name) = group_name else {
        tx.rollback().await?;
        return Ok(Outcome::NotFound);
    };

    let term_name: Option<String> =
        sqlx::query_scalar("SELECT name FROM leadership_terms WHERE id = $1")
            .bind(input.term_id)
            .fetch_optional(&mut *tx)
            .await?;
    let Some(term_name) = term_name else {
        tx.rollback().await?;
        return Ok(Outcome::NotFound);
    };

    // Verify student exists and is inside actor's manageable dormitories
    let student_row = sqlx::query(
        r#"SELECT s.id, s.nis, s.name, s.group_scope, d.name AS dormitory_name
           FROM academic_students s
           LEFT JOIN academic_dormitories d ON d.id = s.dormitory_id
           WHERE s.id = $1
             AND s.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($2))
             AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = s.id)"#,
    )
    .bind(input.student_id)
    .bind(actor)
    .fetch_optional(&mut *tx)
    .await?;

    let Some(student_row) = student_row else {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "leadership.assignment_create",
            "denied",
            Some(input.student_id),
        )
        .await?;
        return Ok(Outcome::NotFound);
    };

    let id = Uuid::new_v4();
    let res = sqlx::query(
        r#"INSERT INTO leadership_assignments(
             id, group_id, term_id, student_id, role, notes, source, assigned_by_user_id
           )
           VALUES($1, $2, $3, $4, $5, $6, 'OPERATIONAL', $7)
           RETURNING to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at"#,
    )
    .bind(id)
    .bind(input.group_id)
    .bind(input.term_id)
    .bind(input.student_id)
    .bind(&input.role)
    .bind(&input.notes)
    .bind(actor)
    .fetch_one(&mut *tx)
    .await;

    let created_row = match res {
        Ok(r) => r,
        Err(err) => {
            if let Some(constraint) = is_unique_violation(&err) {
                tx.rollback().await?;
                if constraint == "leadership_assignments_one_chairman_uidx" {
                    return Ok(Outcome::Conflict(
                        "Kepengurusan ini sudah memiliki Ketua pada periode tersebut.",
                    ));
                }
                return Ok(Outcome::Conflict(
                    "Santri sudah memegang jabatan kepengurusan pada periode tersebut.",
                ));
            }
            return Err(err);
        }
    };

    sqlx::query(
        "INSERT INTO leadership_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'leadership.assignment_create','success',$4)",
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
        "groupId": input.group_id,
        "groupName": group_name,
        "termId": input.term_id,
        "termName": term_name,
        "studentId": input.student_id,
        "studentNis": student_row.try_get::<String, _>("nis")?,
        "studentName": student_row.try_get::<String, _>("name")?,
        "groupScope": student_row.try_get::<String, _>("group_scope")?,
        "dormitoryName": student_row.try_get::<Option<String>, _>("dormitory_name")?,
        "role": input.role,
        "notes": input.notes,
        "source": "OPERATIONAL",
        "createdAt": created_row.try_get::<String, _>("created_at")?
    })))
}

pub async fn delete_assignment(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    assignment_id: Uuid,
) -> Result<Outcome<Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    if !has_any_permission(&mut tx, actor, &[("leadership.list", "delete")]).await? {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "leadership.assignment_delete",
            "denied",
            Some(assignment_id),
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }

    let deleted: Option<Uuid> = sqlx::query_scalar(
        r#"DELETE FROM leadership_assignments a
           USING academic_students s
           WHERE a.id = $1
             AND s.id = a.student_id
             AND s.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($2))
           RETURNING a.id"#,
    )
    .bind(assignment_id)
    .bind(actor)
    .fetch_optional(&mut *tx)
    .await?;

    let Some(id) = deleted else {
        tx.rollback().await?;
        return Ok(Outcome::NotFound);
    };

    sqlx::query(
        "INSERT INTO leadership_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'leadership.assignment_delete','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Outcome::Ok(json!({ "id": id, "deleted": true })))
}

pub async fn student_leadership_history(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    student_id: Uuid,
) -> Result<Outcome<Vec<Value>>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    if !has_any_permission(
        &mut tx,
        actor,
        &[
            ("student", "view"),
            ("leadership", "view"),
            ("leadership.list", "view"),
        ],
    )
    .await?
    {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "leadership.student_history",
            "denied",
            Some(student_id),
        )
        .await?;
        return Ok(Outcome::Forbidden);
    }

    let visible: bool = sqlx::query_scalar(
        r#"SELECT EXISTS(
             SELECT 1 FROM academic_students s
             WHERE s.id = $1
               AND s.dormitory_id IN (SELECT dormitory_id FROM access_effective_dormitories($2))
               AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = s.id)
           )"#,
    )
    .bind(student_id)
    .bind(actor)
    .fetch_one(&mut *tx)
    .await?;

    if !visible {
        tx.rollback().await?;
        return Ok(Outcome::NotFound);
    }

    let rows = sqlx::query(
        r#"SELECT a.id, a.group_id, g.name AS group_name,
                  a.term_id, t.name AS term_name,
                  to_char(t.start_date, 'YYYY-MM-DD') AS term_start_date,
                  to_char(t.end_date, 'YYYY-MM-DD') AS term_end_date,
                  a.role, a.notes, a.source,
                  to_char(a.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
           FROM leadership_assignments a
           JOIN leadership_groups g ON g.id = a.group_id
           JOIN leadership_terms t ON t.id = a.term_id
           WHERE a.student_id = $1
           ORDER BY t.start_date DESC, a.created_at DESC"#,
    )
    .bind(student_id)
    .fetch_all(&mut *tx)
    .await?;

    let items: Vec<Value> = rows
        .into_iter()
        .map(|r| {
            Ok(json!({
                "id": r.try_get::<Uuid, _>("id")?,
                "groupId": r.try_get::<Uuid, _>("group_id")?,
                "groupName": r.try_get::<String, _>("group_name")?,
                "termId": r.try_get::<Uuid, _>("term_id")?,
                "termName": r.try_get::<String, _>("term_name")?,
                "termStartDate": r.try_get::<String, _>("term_start_date")?,
                "termEndDate": r.try_get::<String, _>("term_end_date")?,
                "role": r.try_get::<String, _>("role")?,
                "notes": r.try_get::<Option<String>, _>("notes")?,
                "source": r.try_get::<String, _>("source")?,
                "createdAt": r.try_get::<String, _>("created_at")?
            }))
        })
        .collect::<Result<_, sqlx::Error>>()?;

    sqlx::query(
        "INSERT INTO leadership_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'leadership.student_history','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(student_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Outcome::Ok(items))
}

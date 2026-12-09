use super::{
    application::{
        CancelExamRegistrationInput, CreateExamRegistrationInput, RecordExamResultInput,
        ValidatedExamSksLookupQuery, ValidatedExamStudentLookupQuery, ValidatedListQuery,
    },
    domain,
};
use serde_json::Value;
use sqlx::{PgPool, Row};
use uuid::Uuid;

const REG_OBJECT: &str = r#"json_build_object(
  'id', r.id,
  'legacyId', r.legacy_id,
  'studentId', r.student_id,
  'studentName', s.name,
  'studentNis', s.nis,
  'dormitoryId', r.dormitory_id,
  'dormitoryName', d.name,
  'groupScope', r.group_scope,
  'sksVersionId', r.sks_version_id,
  'sksName', sks.name,
  'sksKey', sks.sks_key,
  'trackId', sks.track_id,
  'trackName', tr.name,
  'passingGrade', COALESCE(sks.passing_grade, 0),
  'scheduledAt', CASE WHEN r.scheduled_at IS NULL THEN NULL ELSE to_char(r.scheduled_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END,
  'scheduledDate', CASE WHEN r.scheduled_date IS NULL THEN NULL ELSE to_char(r.scheduled_date,'YYYY-MM-DD') END,
  'status', r.status,
  'source', r.source,
  'revision', r.revision,
  'createdAt', to_char(r.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  'result', CASE WHEN res.id IS NULL THEN NULL ELSE json_build_object(
    'id', res.id,
    'score', res.score,
    'passingGradeSnapshot', res.passing_grade_snapshot,
    'passed', res.passed,
    'attemptNumber', res.attempt_number,
    'revision', res.revision,
    'gradedAt', to_char(res.graded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
  ) END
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
        "INSERT INTO academic_exam_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,$4,$5,$6)",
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

pub async fn list_registrations(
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
        "SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE ap.resource='academic.registration-test' AND ap.action='view'))",
    )
    .bind(actor)
    .fetch_one(&mut *tx)
    .await?;
    if !permitted {
        return Ok(None);
    }

    let filter = r#" FROM academic_exam_registrations r
      JOIN academic_students s ON s.id=r.student_id
      JOIN academic_dormitories d ON d.id=r.dormitory_id
      JOIN academic_sks_versions sks ON sks.id=r.sks_version_id
      LEFT JOIN academic_tracks tr ON tr.id=sks.track_id
      LEFT JOIN academic_exam_results res ON res.registration_id=r.id
      WHERE r.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
        AND ($2::uuid IS NULL OR r.dormitory_id=$2)
        AND ($3::uuid IS NULL OR r.student_id=$3)
        AND ($4::uuid IS NULL OR r.sks_version_id=$4)
        AND ($5::text IS NULL OR r.status=$5)
        AND ($6::text IS NULL OR r.source=$6)
        AND ($7::text IS NULL OR r.scheduled_date=$7::text::date)
        AND ($8::text IS NULL OR s.name ILIKE '%' || $8 || '%' OR s.nis ILIKE '%' || $8 || '%' OR sks.name ILIKE '%' || $8 || '%')"#;

    let total: i64 = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("SELECT count(*) {filter}")))
        .bind(actor)
        .bind(q.dormitory_id)
        .bind(q.student_id)
        .bind(q.sks_version_id)
        .bind(&q.status)
        .bind(&q.source)
        .bind(&q.date)
        .bind(&q.search)
        .fetch_one(&mut *tx)
        .await?;

    let rows: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {REG_OBJECT} {filter} ORDER BY (r.status <> 'PENDING') ASC, r.scheduled_at DESC NULLS LAST, r.created_at DESC, r.id DESC LIMIT $9 OFFSET $10"
    )))
    .bind(actor)
    .bind(q.dormitory_id)
    .bind(q.student_id)
    .bind(q.sks_version_id)
    .bind(&q.status)
    .bind(&q.source)
    .bind(&q.date)
    .bind(&q.search)
    .bind(q.limit)
    .bind(q.offset)
    .fetch_all(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO academic_exam_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'exam.registration_list','success')",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Some((rows, total)))
}

pub async fn create_registration(
    pool: &PgPool,
    actor: Uuid,
    session: &[u8],
    csrf: &[u8],
    request: Uuid,
    input: &CreateExamRegistrationInput,
) -> Result<WriteOutcome, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE")
        .bind(actor)
        .bind(session)
        .fetch_optional(&mut *tx)
        .await?;
    let permitted: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions ss ON ss.user_id=u.id WHERE u.id=$1 AND u.enabled AND ss.token_hash=$2 AND ss.csrf_hash=$3 AND ss.revoked_at IS NULL AND ss.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE ap.resource='academic.registration-test' AND ap.action='create'))",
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
            "exam.registration_create",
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
            "exam.registration_create",
            "denied",
            Some(input.student_id),
        )
        .await?;
        return Ok(WriteOutcome::NotFound);
    };
    let dormitory_id: Uuid = student.try_get("dormitory_id")?;
    let group_scope: String = student.try_get("group_scope")?;

    let sks_exists: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM academic_sks_versions WHERE id=$1 AND deleted_at IS NULL)",
    )
    .bind(input.sks_version_id)
    .fetch_one(&mut *tx)
    .await?;
    if !sks_exists {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "exam.registration_create",
            "denied",
            Some(input.sks_version_id),
        )
        .await?;
        return Ok(WriteOutcome::NotFound);
    }

    let reg_id = Uuid::new_v4();
    let insert_res = sqlx::query(
        r#"INSERT INTO academic_exam_registrations(
             id, student_id, dormitory_id, group_scope, sks_version_id,
             scheduled_at, scheduled_date, status, revision, source, created_by_user_id
           ) VALUES (
             $1, $2, $3, $4, $5,
             COALESCE($6::timestamptz, clock_timestamp()),
             (COALESCE($6::timestamptz, clock_timestamp()) AT TIME ZONE 'Asia/Jakarta')::date,
             'PENDING', 0, 'OPERATIONAL', $7
           )"#,
    )
    .bind(reg_id)
    .bind(input.student_id)
    .bind(dormitory_id)
    .bind(&group_scope)
    .bind(input.sks_version_id)
    .bind(&input.scheduled_at)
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
                "exam.registration_create",
                "denied",
                Some(input.student_id),
            )
            .await?;
            return Ok(WriteOutcome::Conflict);
        }
        return Err(err);
    }

    let created: Value = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {REG_OBJECT} FROM academic_exam_registrations r JOIN academic_students s ON s.id=r.student_id JOIN academic_dormitories d ON d.id=r.dormitory_id JOIN academic_sks_versions sks ON sks.id=r.sks_version_id LEFT JOIN academic_tracks tr ON tr.id=sks.track_id LEFT JOIN academic_exam_results res ON res.registration_id=r.id WHERE r.id=$1"
    )))
    .bind(reg_id)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO academic_exam_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'exam.registration_create','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(reg_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(WriteOutcome::Ok(created))
}

pub async fn cancel_registration(
    pool: &PgPool,
    actor: Uuid,
    session: &[u8],
    csrf: &[u8],
    request: Uuid,
    reg_id: Uuid,
    input: &CancelExamRegistrationInput,
) -> Result<WriteOutcome, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE")
        .bind(actor)
        .bind(session)
        .fetch_optional(&mut *tx)
        .await?;
    let permitted: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions ss ON ss.user_id=u.id WHERE u.id=$1 AND u.enabled AND ss.token_hash=$2 AND ss.csrf_hash=$3 AND ss.revoked_at IS NULL AND ss.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE ap.resource='academic.registration-test' AND ap.action='update'))",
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
            "exam.registration_cancel",
            "denied",
            Some(reg_id),
        )
        .await?;
        return Ok(WriteOutcome::Forbidden);
    }

    let row = sqlx::query(
        "SELECT r.status, r.revision FROM academic_exam_registrations r WHERE r.id=$2 AND r.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)) FOR UPDATE",
    )
    .bind(actor)
    .bind(reg_id)
    .fetch_optional(&mut *tx)
    .await?;
    let Some(row) = row else {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "exam.registration_cancel",
            "denied",
            Some(reg_id),
        )
        .await?;
        return Ok(WriteOutcome::NotFound);
    };
    let status: String = row.try_get("status")?;
    let revision: i32 = row.try_get("revision")?;

    if status != "PENDING" || revision != input.expected_revision {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "exam.registration_cancel",
            "denied",
            Some(reg_id),
        )
        .await?;
        return Ok(WriteOutcome::Conflict);
    }

    sqlx::query(
        "UPDATE academic_exam_registrations SET status='CANCELLED', revision=revision+1, updated_at=clock_timestamp() WHERE id=$1",
    )
    .bind(reg_id)
    .execute(&mut *tx)
    .await?;

    let updated: Value = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {REG_OBJECT} FROM academic_exam_registrations r JOIN academic_students s ON s.id=r.student_id JOIN academic_dormitories d ON d.id=r.dormitory_id JOIN academic_sks_versions sks ON sks.id=r.sks_version_id LEFT JOIN academic_tracks tr ON tr.id=sks.track_id LEFT JOIN academic_exam_results res ON res.registration_id=r.id WHERE r.id=$1"
    )))
    .bind(reg_id)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO academic_exam_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'exam.registration_cancel','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(reg_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(WriteOutcome::Ok(updated))
}

pub async fn upsert_result(
    pool: &PgPool,
    actor: Uuid,
    session: &[u8],
    csrf: &[u8],
    request: Uuid,
    reg_id: Uuid,
    input: &RecordExamResultInput,
) -> Result<WriteOutcome, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE")
        .bind(actor)
        .bind(session)
        .fetch_optional(&mut *tx)
        .await?;
    let (has_update, has_correct): (bool, bool) = sqlx::query_as(
        r#"SELECT
             EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions ss ON ss.user_id=u.id WHERE u.id=$1 AND u.enabled AND ss.token_hash=$2 AND ss.csrf_hash=$3 AND ss.revoked_at IS NULL AND ss.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE ap.resource='academic.registration-test' AND ap.action='update')),
             EXISTS(SELECT 1 FROM identity_users u JOIN identity_sessions ss ON ss.user_id=u.id WHERE u.id=$1 AND u.enabled AND ss.token_hash=$2 AND ss.csrf_hash=$3 AND ss.revoked_at IS NULL AND ss.expires_at>clock_timestamp() AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE ap.resource='academic.registration-test' AND ap.action='correct'))"#,
    )
    .bind(actor)
    .bind(session)
    .bind(csrf)
    .fetch_one(&mut *tx)
    .await?;
    if !has_update && !has_correct {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "exam.result_record",
            "denied",
            Some(reg_id),
        )
        .await?;
        return Ok(WriteOutcome::Forbidden);
    }

    let reg = sqlx::query(
        r#"SELECT r.student_id, r.sks_version_id, r.status, r.revision,
                  COALESCE(sks.passing_grade, 0) AS passing_grade,
                  sks.sks_key, sks.track_id
           FROM academic_exam_registrations r
           JOIN academic_sks_versions sks ON sks.id = r.sks_version_id
           WHERE r.id=$2
             AND r.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
           FOR UPDATE OF r"#,
    )
    .bind(actor)
    .bind(reg_id)
    .fetch_optional(&mut *tx)
    .await?;
    let Some(reg) = reg else {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "exam.result_record",
            "denied",
            Some(reg_id),
        )
        .await?;
        return Ok(WriteOutcome::NotFound);
    };

    let student_id: Uuid = reg.try_get("student_id")?;
    let sks_version_id: Uuid = reg.try_get("sks_version_id")?;
    let status: String = reg.try_get("status")?;
    let reg_revision: i32 = reg.try_get("revision")?;
    let passing_grade: i32 = reg.try_get("passing_grade")?;
    let sks_key: Option<String> = reg.try_get("sks_key")?;
    let track_id: Option<Uuid> = reg.try_get("track_id")?;

    if status == "CANCELLED" {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "exam.result_record",
            "denied",
            Some(reg_id),
        )
        .await?;
        return Ok(WriteOutcome::Conflict);
    }

    let existing_result = sqlx::query(
        "SELECT id, score, passing_grade_snapshot, passed, revision FROM academic_exam_results WHERE registration_id=$1 FOR UPDATE",
    )
    .bind(reg_id)
    .fetch_optional(&mut *tx)
    .await?;

    let audit_action = if let Some(res_row) = existing_result {
        // Correction flow on an already graded registration requires dedicated academic.registration-test:correct
        if !has_correct {
            tx.rollback().await?;
            audit(
                pool,
                Some(actor),
                request,
                "exam.result_correct",
                "denied",
                Some(reg_id),
            )
            .await?;
            return Ok(WriteOutcome::Forbidden);
        }
        let Some(reason) = input
            .reason
            .as_deref()
            .filter(|v| domain::valid_reason(v))
            .map(|v| v.trim().to_string())
        else {
            tx.rollback().await?;
            audit(
                pool,
                Some(actor),
                request,
                "exam.result_correct",
                "denied",
                Some(reg_id),
            )
            .await?;
            return Ok(WriteOutcome::Invalid);
        };
        let res_id: Uuid = res_row.try_get("id")?;
        let old_score: f64 = res_row.try_get("score")?;
        let snapshot_kkm: i32 = res_row.try_get("passing_grade_snapshot")?;
        let old_passed: bool = res_row.try_get("passed")?;
        let res_revision: i32 = res_row.try_get("revision")?;

        if res_revision != input.expected_revision {
            tx.rollback().await?;
            audit(
                pool,
                Some(actor),
                request,
                "exam.result_correct",
                "denied",
                Some(reg_id),
            )
            .await?;
            return Ok(WriteOutcome::Conflict);
        }

        let new_passed = domain::is_passed(input.score, snapshot_kkm);
        sqlx::query(
            "UPDATE academic_exam_results SET score=$2, passed=$3, revision=revision+1, updated_at=clock_timestamp() WHERE id=$1",
        )
        .bind(res_id)
        .bind(input.score)
        .bind(new_passed)
        .execute(&mut *tx)
        .await?;

        sqlx::query(
            "INSERT INTO academic_exam_result_corrections(id,result_id,actor_id,old_score,new_score,old_passed,new_passed,reason) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
        )
        .bind(Uuid::new_v4())
        .bind(res_id)
        .bind(actor)
        .bind(old_score)
        .bind(input.score)
        .bind(old_passed)
        .bind(new_passed)
        .bind(&reason)
        .execute(&mut *tx)
        .await?;

        "exam.result_correct"
    } else {
        // Initial grading flow for PENDING registration requires academic.registration-test:update
        if !has_update {
            tx.rollback().await?;
            audit(
                pool,
                Some(actor),
                request,
                "exam.result_record",
                "denied",
                Some(reg_id),
            )
            .await?;
            return Ok(WriteOutcome::Forbidden);
        }
        if reg_revision != input.expected_revision {
            tx.rollback().await?;
            audit(
                pool,
                Some(actor),
                request,
                "exam.result_record",
                "denied",
                Some(reg_id),
            )
            .await?;
            return Ok(WriteOutcome::Conflict);
        }

        let prior_attempts: i64 = sqlx::query_scalar(
            r#"SELECT count(*)
               FROM academic_exam_results er
               JOIN academic_exam_registrations r2 ON r2.id = er.registration_id
               JOIN academic_sks_versions s2 ON s2.id = r2.sks_version_id
               WHERE r2.student_id = $1
                 AND (
                   r2.sks_version_id = $2
                   OR ($3::text IS NOT NULL AND s2.sks_key = $3 AND s2.track_id IS NOT DISTINCT FROM $4)
                 )"#,
        )
        .bind(student_id)
        .bind(sks_version_id)
        .bind(&sks_key)
        .bind(track_id)
        .fetch_one(&mut *tx)
        .await?;

        let attempt_number = i32::try_from(prior_attempts + 1).unwrap_or(i32::MAX);
        let passed = domain::is_passed(input.score, passing_grade);

        sqlx::query(
            r#"INSERT INTO academic_exam_results(
                 id, registration_id, score, passing_grade_snapshot, passed,
                 attempt_number, revision, graded_by_user_id
               ) VALUES ($1, $2, $3, $4, $5, $6, 0, $7)"#,
        )
        .bind(Uuid::new_v4())
        .bind(reg_id)
        .bind(input.score)
        .bind(passing_grade)
        .bind(passed)
        .bind(attempt_number)
        .bind(actor)
        .execute(&mut *tx)
        .await?;

        sqlx::query(
            "UPDATE academic_exam_registrations SET status='COMPLETED', revision=revision+1, updated_at=clock_timestamp() WHERE id=$1",
        )
        .bind(reg_id)
        .execute(&mut *tx)
        .await?;

        "exam.result_record"
    };

    let updated: Value = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {REG_OBJECT} FROM academic_exam_registrations r JOIN academic_students s ON s.id=r.student_id JOIN academic_dormitories d ON d.id=r.dormitory_id JOIN academic_sks_versions sks ON sks.id=r.sks_version_id LEFT JOIN academic_tracks tr ON tr.id=sks.track_id LEFT JOIN academic_exam_results res ON res.registration_id=r.id WHERE r.id=$1"
    )))
    .bind(reg_id)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO academic_exam_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,$4,'success',$5)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(audit_action)
    .bind(reg_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(WriteOutcome::Ok(updated))
}

pub async fn student_progress(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    student_id: Uuid,
) -> Result<WriteOutcome, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    let permitted: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE (ap.resource='academic.registration-test' AND ap.action='view') OR (ap.resource='student' AND ap.action='view')))",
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
            "exam.progress_view",
            "denied",
            Some(student_id),
        )
        .await?;
        return Ok(WriteOutcome::Forbidden);
    }

    let student = sqlx::query(
        r#"SELECT s.id, s.name, s.nis, s.group_scope, s.dormitory_id, d.name AS dormitory_name,
                  c.id AS class_id, c.name AS class_name,
                  tr.id AS track_id, tr.name AS track_name
           FROM academic_students s
           LEFT JOIN academic_dormitories d ON d.id = s.dormitory_id
           LEFT JOIN academic_classes c ON c.id = s.class_id
           LEFT JOIN academic_tracks tr ON tr.id = c.track_id
           WHERE s.id=$2
             AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id=s.id)
             AND COALESCE(
               s.dormitory_id,
               (SELECT h.dormitory_id FROM academic_student_dormitory_history h WHERE h.student_id=s.id ORDER BY h.start_at DESC NULLS LAST, h.id DESC LIMIT 1)
             ) IN (SELECT dormitory_id FROM access_manageable_dormitories($1))"#,
    )
    .bind(actor)
    .bind(student_id)
    .fetch_optional(&mut *tx)
    .await?;

    let Some(student) = student else {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "exam.progress_view",
            "denied",
            Some(student_id),
        )
        .await?;
        return Ok(WriteOutcome::NotFound);
    };

    let track_id: Option<Uuid> = student.try_get("track_id")?;

    // Compute per-logical-SKS progress for the student's current track (latest non-deleted version per logical key).
    let track_items: Vec<Value> = if let Some(tid) = track_id {
        sqlx::query_scalar(
            r#"WITH active_sks AS (
                 SELECT DISTINCT ON (COALESCE(v.sks_key, v.id::text))
                   v.id AS sks_version_id,
                   COALESCE(v.sks_key, v.id::text) AS logical_key,
                   v.sks_key,
                   v.name AS sks_name,
                   COALESCE(v.passing_grade, 0) AS passing_grade
                 FROM academic_sks_versions v
                 WHERE v.track_id = $1 AND v.deleted_at IS NULL
                 ORDER BY COALESCE(v.sks_key, v.id::text), v.valid_from DESC, v.id DESC
               ),
               student_results AS (
                 SELECT
                   COALESCE(sv.sks_key, sv.id::text) AS logical_key,
                   er.score,
                   er.passed,
                   er.attempt_number,
                   er.graded_at,
                   er.id AS result_id,
                   r.status AS reg_status
                 FROM academic_exam_registrations r
                 JOIN academic_sks_versions sv ON sv.id = r.sks_version_id
                 LEFT JOIN academic_exam_results er ON er.registration_id = r.id
                 WHERE r.student_id = $2 AND sv.track_id = $1 AND r.status <> 'CANCELLED'
               )
               SELECT json_build_object(
                 'sksVersionId', a.sks_version_id,
                 'sksKey', a.sks_key,
                 'sksName', a.sks_name,
                 'passingGrade', a.passing_grade,
                 'passed', COALESCE(bool_or(sr.passed), false),
                 'bestScore', max(sr.score),
                 'latestScore', (ARRAY_AGG(sr.score ORDER BY sr.graded_at DESC NULLS LAST, sr.result_id DESC) FILTER (WHERE sr.score IS NOT NULL))[1],
                 'attemptCount', count(sr.result_id),
                 'latestAttemptNumber', max(sr.attempt_number),
                 'hasPendingRegistration', COALESCE(bool_or(sr.reg_status = 'PENDING'), false)
               )
               FROM active_sks a
               LEFT JOIN student_results sr ON sr.logical_key = a.logical_key
               GROUP BY a.sks_version_id, a.sks_key, a.sks_name, a.passing_grade
               ORDER BY a.sks_name ASC, a.sks_version_id ASC"#,
        )
        .bind(tid)
        .bind(student_id)
        .fetch_all(&mut *tx)
        .await?
    } else {
        Vec::new()
    };

    let total_track_sks = track_items.len() as i64;
    let passed_track_sks = track_items
        .iter()
        .filter(|v| v.get("passed").and_then(Value::as_bool) == Some(true))
        .count() as i64;
    let completion_percent = if total_track_sks > 0 {
        ((passed_track_sks as f64 / total_track_sks as f64) * 1000.0).round() / 10.0
    } else {
        0.0
    };

    let recent_registrations: Vec<Value> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {REG_OBJECT} FROM academic_exam_registrations r JOIN academic_students s ON s.id=r.student_id JOIN academic_dormitories d ON d.id=r.dormitory_id JOIN academic_sks_versions sks ON sks.id=r.sks_version_id LEFT JOIN academic_tracks tr ON tr.id=sks.track_id LEFT JOIN academic_exam_results res ON res.registration_id=r.id WHERE r.student_id=$1 ORDER BY r.scheduled_at DESC NULLS LAST, r.created_at DESC, r.id DESC LIMIT 50"
    )))
    .bind(student_id)
    .fetch_all(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO academic_exam_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'exam.progress_view','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(student_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    let payload = serde_json::json!({
        "studentId": student.try_get::<Uuid, _>("id")?,
        "studentName": student.try_get::<String, _>("name")?,
        "studentNis": student.try_get::<String, _>("nis")?,
        "groupScope": student.try_get::<String, _>("group_scope")?,
        "dormitoryName": student.try_get::<Option<String>, _>("dormitory_name")?,
        "className": student.try_get::<Option<String>, _>("class_name")?,
        "trackId": track_id,
        "trackName": student.try_get::<Option<String>, _>("track_name")?,
        "totalTrackSks": total_track_sks,
        "passedTrackSks": passed_track_sks,
        "completionPercent": completion_percent,
        "trackItems": track_items,
        "recentRegistrations": recent_registrations
    });
    Ok(WriteOutcome::Ok(payload))
}

pub async fn lookup_students(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    q: &ValidatedExamStudentLookupQuery,
) -> Result<Option<Vec<Value>>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    let permitted: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE ap.resource='academic.registration-test' AND ap.action='create'))",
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
            'trackId', tr.id,
            'trackName', tr.name,
            'groupScope', s.group_scope
        )
        FROM academic_students s
        JOIN academic_dormitories d ON d.id = s.dormitory_id
        LEFT JOIN academic_classes c ON c.id = s.class_id
        LEFT JOIN academic_tracks tr ON tr.id = c.track_id
        WHERE s.status = 'ACTIVE'
          AND s.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
          AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = s.id)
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
        "INSERT INTO academic_exam_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'exam.student_lookup','success')",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Some(rows))
}

pub async fn lookup_sks_versions(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    q: &ValidatedExamSksLookupQuery,
) -> Result<Option<Vec<Value>>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    let permitted: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE ap.resource='academic.registration-test' AND ap.action='create'))",
    )
    .bind(actor)
    .fetch_one(&mut *tx)
    .await?;
    if !permitted {
        return Ok(None);
    }

    let rows: Vec<Value> = sqlx::query_scalar(
        r#"SELECT json_build_object(
            'id', sks.id,
            'name', sks.name,
            'sksKey', sks.sks_key,
            'passingGrade', COALESCE(sks.passing_grade, 0),
            'trackId', tr.id,
            'trackName', tr.name
        )
        FROM academic_sks_versions sks
        JOIN academic_tracks tr ON tr.id = sks.track_id
        WHERE sks.deleted_at IS NULL
          AND (sks.valid_to IS NULL OR sks.valid_to > (clock_timestamp() AT TIME ZONE 'Asia/Jakarta'))
          AND (
            EXISTS(
              SELECT 1 FROM academic_dormitory_tracks dt
              WHERE dt.track_id = tr.id
                AND dt.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
            )
            OR EXISTS(
              SELECT 1 FROM academic_classes c
              WHERE c.track_id = tr.id
                AND c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
            )
          )
          AND ($2::uuid IS NULL OR sks.track_id = $2)
          AND ($3::text IS NULL OR position(lower($3) in lower(sks.name)) > 0 OR position(lower($3) in lower(tr.name)) > 0 OR position(lower($3) in lower(COALESCE(sks.sks_key, ''))) > 0)
        ORDER BY tr.name ASC, sks.name ASC, sks.id ASC
        LIMIT $4"#,
    )
    .bind(actor)
    .bind(q.track_id)
    .bind(&q.search)
    .bind(q.limit)
    .fetch_all(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO academic_exam_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'exam.sks_lookup','success')",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Some(rows))
}

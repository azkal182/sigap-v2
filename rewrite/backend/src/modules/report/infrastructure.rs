use super::{
    application::{
        HomeroomReportQuery, MonthExportQuery, ProgressReportQuery, ValidatedAttendanceReportQuery,
    },
    domain, export,
};
use serde_json::{Value, json};
use sqlx::{PgPool, Row};
use uuid::Uuid;

pub enum ReportOutcome<T> {
    Ok(T),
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
        "INSERT INTO academic_report_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,$4,$5,$6)",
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

pub async fn attendance_report(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    q: &ValidatedAttendanceReportQuery,
) -> Result<ReportOutcome<Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    let permitted: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE ap.resource='report-attend' AND ap.action='view'))",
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
            "report.attendance_view",
            "denied",
            None,
        )
        .await?;
        return Ok(ReportOutcome::Forbidden);
    }

    let (default_from, default_to): (String, String) = sqlx::query_as(
        "SELECT to_char(date_trunc('month', (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date)::date, 'YYYY-MM-DD'), to_char((clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD')",
    )
    .fetch_one(&mut *tx)
    .await?;
    let date_from = q.date_from.as_deref().unwrap_or(&default_from);
    let date_to = q.date_to.as_deref().unwrap_or(&default_to);

    let rows = sqlx::query(
        r#"WITH combined AS (
             SELECT c.id AS class_id, c.name AS class_name, d.id AS dormitory_id, d.name AS dormitory_name, d.group_scope, r.status
             FROM academic_attendance_records r
             JOIN academic_attendance_sessions ses ON ses.id = r.session_id
             JOIN academic_classes c ON c.id = ses.class_id
             JOIN academic_dormitories d ON d.id = c.dormitory_id
             WHERE c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
               AND ses.attendance_date BETWEEN $2::text::date AND $3::text::date
               AND ($4::uuid IS NULL OR d.id = $4)
               AND ($5::uuid IS NULL OR c.id = $5)
             UNION ALL
             SELECT c.id AS class_id, c.name AS class_name, d.id AS dormitory_id, d.name AS dormitory_name, d.group_scope, r.status
             FROM academic_legacy_attendance_records r
             JOIN academic_schedule_versions v ON v.id = r.schedule_id
             JOIN academic_classes c ON c.id = v.class_id
             JOIN academic_dormitories d ON d.id = c.dormitory_id
             WHERE c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
               AND r.source_date_key::date BETWEEN $2::text::date AND $3::text::date
               AND ($4::uuid IS NULL OR d.id = $4)
               AND ($5::uuid IS NULL OR c.id = $5)
           )
           SELECT
             dormitory_id, dormitory_name, group_scope, class_id, class_name,
             COUNT(*) AS total_records,
             COUNT(*) FILTER (WHERE status = 'PRESENT') AS present_cnt,
             COUNT(*) FILTER (WHERE status = 'SICK') AS sick_cnt,
             COUNT(*) FILTER (WHERE status = 'PERMIT') AS permit_cnt,
             COUNT(*) FILTER (WHERE status = 'ABSENT') AS absent_cnt
           FROM combined
           GROUP BY dormitory_id, dormitory_name, group_scope, class_id, class_name
           ORDER BY dormitory_name ASC, class_name ASC"#,
    )
    .bind(actor)
    .bind(date_from)
    .bind(date_to)
    .bind(q.dormitory_id)
    .bind(q.class_id)
    .fetch_all(&mut *tx)
    .await?;

    let mut total_records = 0i64;
    let mut present = 0i64;
    let mut sick = 0i64;
    let mut permit = 0i64;
    let mut absent = 0i64;

    let mut by_class = Vec::new();
    let mut dorm_map = std::collections::BTreeMap::new();

    for row in rows {
        let dorm_id: Uuid = row.try_get("dormitory_id")?;
        let dorm_name: String = row.try_get("dormitory_name")?;
        let group_scope: String = row.try_get("group_scope")?;
        let class_id: Uuid = row.try_get("class_id")?;
        let class_name: String = row.try_get("class_name")?;
        let t: i64 = row.try_get("total_records")?;
        let p: i64 = row.try_get("present_cnt")?;
        let s: i64 = row.try_get("sick_cnt")?;
        let pm: i64 = row.try_get("permit_cnt")?;
        let a: i64 = row.try_get("absent_cnt")?;

        total_records += t;
        present += p;
        sick += s;
        permit += pm;
        absent += a;

        if by_class.len() < 200 {
            by_class.push(json!({
                "classId": class_id,
                "className": class_name,
                "dormitoryId": dorm_id,
                "dormitoryName": dorm_name,
                "totalRecords": t,
                "present": p,
                "sick": s,
                "permit": pm,
                "absent": a,
                "attendancePercent": domain::percent_1dp(p, t)
            }));
        }

        let entry = dorm_map
            .entry((dorm_name, dorm_id))
            .or_insert_with(|| (group_scope, 0, 0, 0, 0, 0));
        entry.1 += t;
        entry.2 += p;
        entry.3 += s;
        entry.4 += pm;
        entry.5 += a;
    }

    let by_dormitory: Vec<Value> = dorm_map
        .into_iter()
        .map(|((dorm_name, dorm_id), (group_scope, t, p, s, pm, a))| {
            json!({
                "dormitoryId": dorm_id,
                "dormitoryName": dorm_name,
                "groupScope": group_scope,
                "totalRecords": t,
                "present": p,
                "sick": s,
                "permit": pm,
                "absent": a,
                "attendancePercent": domain::percent_1dp(p, t)
            })
        })
        .collect();

    sqlx::query(
        "INSERT INTO academic_report_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'report.attendance_view','success')",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(ReportOutcome::Ok(json!({
        "dateFrom": date_from,
        "dateTo": date_to,
        "summary": {
            "totalRecords": total_records,
            "present": present,
            "sick": sick,
            "permit": permit,
            "absent": absent,
            "attendancePercent": domain::percent_1dp(present, total_records)
        },
        "byDormitory": by_dormitory,
        "byClass": by_class
    })))
}

pub async fn academic_progress_report(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    q: &ProgressReportQuery,
) -> Result<ReportOutcome<Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    let permitted: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE ap.resource='dormitory.report' AND ap.action='view'))",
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
            "report.progress_view",
            "denied",
            None,
        )
        .await?;
        return Ok(ReportOutcome::Forbidden);
    }

    let rows = sqlx::query(
        r#"WITH track_sks_totals AS (
             SELECT v.track_id, COUNT(DISTINCT COALESCE(v.sks_key, v.id::text)) AS total_sks
             FROM academic_sks_versions v
             WHERE v.deleted_at IS NULL AND v.track_id IS NOT NULL
             GROUP BY v.track_id
           ),
           student_passed AS (
             SELECT r.student_id, sv.track_id, COUNT(DISTINCT COALESCE(sv.sks_key, sv.id::text)) AS passed_sks
             FROM academic_exam_results er
             JOIN academic_exam_registrations r ON r.id = er.registration_id
             JOIN academic_sks_versions sv ON sv.id = r.sks_version_id
             WHERE er.passed = true AND r.status <> 'CANCELLED' AND sv.track_id IS NOT NULL
             GROUP BY r.student_id, sv.track_id
           )
           SELECT
             s.id AS student_id,
             d.id AS dormitory_id, d.name AS dormitory_name, d.group_scope,
             tr.id AS track_id, tr.name AS track_name,
             COALESCE(NULLIF(tr.target_days, 0), 180) AS target_days,
             GREATEST(0, EXTRACT(DAY FROM ((clock_timestamp() AT TIME ZONE 'Asia/Jakarta') - COALESCE(h.start_at, (clock_timestamp() AT TIME ZONE 'Asia/Jakarta'))))::bigint) AS days_studied,
             COALESCE(tst.total_sks, 0) AS total_sks,
             COALESCE(sp.passed_sks, 0) AS passed_sks
           FROM academic_students s
           JOIN academic_dormitories d ON d.id = s.dormitory_id
           JOIN academic_classes c ON c.id = s.class_id
           JOIN academic_tracks tr ON tr.id = c.track_id
           LEFT JOIN LATERAL (
             SELECT ch.start_at
             FROM academic_student_class_history ch
             WHERE ch.student_id = s.id AND ch.status = 'STUDYING'
             ORDER BY ch.start_at DESC, ch.id DESC
             LIMIT 1
           ) h ON true
           LEFT JOIN track_sks_totals tst ON tst.track_id = tr.id
           LEFT JOIN student_passed sp ON sp.student_id = s.id AND sp.track_id = tr.id
           WHERE s.status = 'ACTIVE'
             AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = s.id)
             AND s.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
             AND ($2::uuid IS NULL OR d.id = $2)
             AND ($3::uuid IS NULL OR tr.id = $3)"#,
    )
    .bind(actor)
    .bind(q.dormitory_id)
    .bind(q.track_id)
    .fetch_all(&mut *tx)
    .await?;

    let mut total_students = 0i64;
    let mut aman = 0i64;
    let mut waspada = 0i64;
    let mut telat = 0i64;
    let mut completion_sum = 0.0f64;

    let mut dorm_map = std::collections::BTreeMap::new();
    let mut track_map = std::collections::BTreeMap::new();

    for row in rows {
        let dorm_id: Uuid = row.try_get("dormitory_id")?;
        let dorm_name: String = row.try_get("dormitory_name")?;
        let group_scope: String = row.try_get("group_scope")?;
        let track_id: Uuid = row.try_get("track_id")?;
        let track_name: String = row.try_get("track_name")?;
        let target_days: i32 = row.try_get("target_days")?;
        let days_studied: i64 = row.try_get("days_studied")?;
        let total_sks: i64 = row.try_get("total_sks")?;
        let passed_sks: i64 = row.try_get("passed_sks")?;

        let status = domain::target_status(days_studied, i64::from(target_days));
        let comp = domain::percent_1dp(passed_sks.min(total_sks), total_sks);

        total_students += 1;
        completion_sum += comp;
        let (a_inc, w_inc, t_inc) = match status {
            "TELAT" => (0, 0, 1),
            "WASPADA" => (0, 1, 0),
            _ => (1, 0, 0),
        };
        aman += a_inc;
        waspada += w_inc;
        telat += t_inc;

        let de = dorm_map
            .entry((dorm_name, dorm_id))
            .or_insert_with(|| (group_scope, 0, 0, 0, 0, 0.0));
        de.1 += 1;
        de.2 += a_inc;
        de.3 += w_inc;
        de.4 += t_inc;
        de.5 += comp;

        let te = track_map
            .entry((track_name, track_id))
            .or_insert_with(|| (i64::from(target_days), 0, 0, 0, 0, 0.0));
        te.1 += 1;
        te.2 += a_inc;
        te.3 += w_inc;
        te.4 += t_inc;
        te.5 += comp;
    }

    let avg_completion = if total_students > 0 {
        ((completion_sum / total_students as f64) * 10.0).round() / 10.0
    } else {
        0.0
    };

    let by_dormitory: Vec<Value> = dorm_map
        .into_iter()
        .map(|((dorm_name, dorm_id), (group_scope, n, a, w, t, csum))| {
            let avg = if n > 0 {
                ((csum / n as f64) * 10.0).round() / 10.0
            } else {
                0.0
            };
            json!({
                "dormitoryId": dorm_id,
                "dormitoryName": dorm_name,
                "groupScope": group_scope,
                "totalStudents": n,
                "aman": a,
                "waspada": w,
                "telat": t,
                "avgCompletionPercent": avg
            })
        })
        .collect();

    let by_track: Vec<Value> = track_map
        .into_iter()
        .map(
            |((track_name, track_id), (target_days, n, a, w, t, csum))| {
                let avg = if n > 0 {
                    ((csum / n as f64) * 10.0).round() / 10.0
                } else {
                    0.0
                };
                json!({
                    "trackId": track_id,
                    "trackName": track_name,
                    "targetDays": target_days,
                    "totalStudents": n,
                    "aman": a,
                    "waspada": w,
                    "telat": t,
                    "avgCompletionPercent": avg
                })
            },
        )
        .collect();

    sqlx::query(
        "INSERT INTO academic_report_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'report.progress_view','success')",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(ReportOutcome::Ok(json!({
        "summary": {
            "totalStudents": total_students,
            "aman": aman,
            "waspada": waspada,
            "telat": telat,
            "amanPercent": domain::percent_1dp(aman, total_students),
            "waspadaPercent": domain::percent_1dp(waspada, total_students),
            "telatPercent": domain::percent_1dp(telat, total_students),
            "avgCompletionPercent": avg_completion
        },
        "byDormitory": by_dormitory,
        "byTrack": by_track
    })))
}

async fn current_jakarta_month(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
) -> Result<String, sqlx::Error> {
    sqlx::query_scalar(
        "SELECT to_char((clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM')",
    )
    .fetch_one(&mut **tx)
    .await
}

async fn actor_report_access(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    actor: Uuid,
) -> Result<(bool, Option<Uuid>), sqlx::Error> {
    sqlx::query_as(
        r#"SELECT
             EXISTS(SELECT 1 FROM identity_users u WHERE u.id=$1 AND u.enabled AND EXISTS(SELECT 1 FROM access_effective_permissions(u.id) ep JOIN access_permissions ap ON ap.id=ep.permission_id WHERE ap.resource='dormitory.report' AND ap.action='view')),
             (SELECT t.id FROM academic_teachers t WHERE t.user_id=$1 AND t.active LIMIT 1)"#,
    )
    .bind(actor)
    .fetch_one(&mut **tx)
    .await
}

async fn fetch_class_student_rows(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    class_id: Uuid,
    month: &str,
) -> Result<Vec<Value>, sqlx::Error> {
    let month_start = format!("{month}-01");
    let rows = sqlx::query(
        r#"WITH track_info AS (
             SELECT c.track_id, COALESCE(NULLIF(tr.target_days, 0), 180) AS target_days,
                    (SELECT COUNT(DISTINCT COALESCE(v.sks_key, v.id::text)) FROM academic_sks_versions v WHERE v.track_id = c.track_id AND v.deleted_at IS NULL) AS total_sks
             FROM academic_classes c
             JOIN academic_tracks tr ON tr.id = c.track_id
             WHERE c.id = $1
           ),
           att AS (
             SELECT r.student_id, r.status
             FROM academic_attendance_records r
             JOIN academic_attendance_sessions ses ON ses.id = r.session_id
             WHERE ses.class_id = $1
               AND ses.attendance_date >= $2::text::date
               AND ses.attendance_date < ($2::text::date + INTERVAL '1 month')::date
             UNION ALL
             SELECT r.student_id, r.status
             FROM academic_legacy_attendance_records r
             JOIN academic_schedule_versions v ON v.id = r.schedule_id
             WHERE v.class_id = $1
               AND r.source_date_key::date >= $2::text::date
               AND r.source_date_key::date < ($2::text::date + INTERVAL '1 month')::date
           ),
           att_agg AS (
             SELECT student_id,
                    COUNT(*) FILTER (WHERE status='PRESENT') AS p,
                    COUNT(*) FILTER (WHERE status='SICK') AS s,
                    COUNT(*) FILTER (WHERE status='PERMIT') AS pm,
                    COUNT(*) FILTER (WHERE status='ABSENT') AS a
             FROM att GROUP BY student_id
           ),
           passed_agg AS (
             SELECT r.student_id, COUNT(DISTINCT COALESCE(sv.sks_key, sv.id::text)) AS passed_sks
             FROM academic_exam_results er
             JOIN academic_exam_registrations r ON r.id = er.registration_id
             JOIN academic_sks_versions sv ON sv.id = r.sks_version_id
             JOIN track_info ti ON ti.track_id = sv.track_id
             WHERE er.passed = true AND r.status <> 'CANCELLED'
             GROUP BY r.student_id
           )
           SELECT
             st.id AS student_id, st.name AS student_name, st.nis AS student_nis,
             COALESCE(aa.p, 0) AS p, COALESCE(aa.s, 0) AS s, COALESCE(aa.pm, 0) AS pm, COALESCE(aa.a, 0) AS a,
             COALESCE(pa.passed_sks, 0) AS passed_sks,
             ti.total_sks,
             ti.target_days,
             GREATEST(0, EXTRACT(DAY FROM ((clock_timestamp() AT TIME ZONE 'Asia/Jakarta') - COALESCE(h.start_at, (clock_timestamp() AT TIME ZONE 'Asia/Jakarta'))))::bigint) AS days_studied
           FROM academic_students st
           CROSS JOIN track_info ti
           LEFT JOIN att_agg aa ON aa.student_id = st.id
           LEFT JOIN passed_agg pa ON pa.student_id = st.id
           LEFT JOIN LATERAL (
             SELECT ch.start_at FROM academic_student_class_history ch
             WHERE ch.student_id = st.id AND ch.status = 'STUDYING'
             ORDER BY ch.start_at DESC, ch.id DESC LIMIT 1
           ) h ON true
           WHERE st.class_id = $1 AND st.status = 'ACTIVE'
             AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = st.id)
           ORDER BY st.name ASC, st.id ASC"#,
    )
    .bind(class_id)
    .bind(&month_start)
    .fetch_all(&mut **tx)
    .await?;

    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        let p: i64 = row.try_get("p")?;
        let s: i64 = row.try_get("s")?;
        let pm: i64 = row.try_get("pm")?;
        let a: i64 = row.try_get("a")?;
        let total_att = p + s + pm + a;
        let passed_sks: i64 = row.try_get("passed_sks")?;
        let total_sks: i64 = row.try_get("total_sks")?;
        let target_days: i32 = row.try_get("target_days")?;
        let days_studied: i64 = row.try_get("days_studied")?;
        out.push(json!({
            "studentId": row.try_get::<Uuid, _>("student_id")?,
            "studentName": row.try_get::<String, _>("student_name")?,
            "studentNis": row.try_get::<String, _>("student_nis")?,
            "present": p,
            "sick": s,
            "permit": pm,
            "absent": a,
            "attendancePercent": domain::percent_1dp(p, total_att),
            "passedSks": passed_sks.min(total_sks),
            "totalTrackSks": total_sks,
            "completionPercent": domain::percent_1dp(passed_sks.min(total_sks), total_sks),
            "targetStatus": domain::target_status(days_studied, i64::from(target_days))
        }));
    }
    Ok(out)
}

pub async fn homeroom_report(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    q: &HomeroomReportQuery,
) -> Result<ReportOutcome<Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    let (has_report_perm, teacher_id) = actor_report_access(&mut tx, actor).await?;
    if !has_report_perm && teacher_id.is_none() {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "report.homeroom_view",
            "denied",
            q.class_id,
        )
        .await?;
        return Ok(ReportOutcome::Forbidden);
    }

    let month = match q.month.as_deref() {
        Some(m) => m.to_string(),
        None => current_jakarta_month(&mut tx).await?,
    };

    let class_rows = sqlx::query(
        r#"SELECT c.id AS class_id, c.name AS class_name, d.name AS dormitory_name, tr.name AS track_name,
                  ht.name AS homeroom_teacher_name,
                  (SELECT COUNT(*) FROM academic_students st WHERE st.class_id = c.id AND st.status = 'ACTIVE' AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = st.id)) AS student_count
           FROM academic_classes c
           JOIN academic_dormitories d ON d.id = c.dormitory_id
           JOIN academic_tracks tr ON tr.id = c.track_id
           LEFT JOIN academic_class_homeroom_assignments ha ON ha.class_id = c.id AND ha.valid_to IS NULL
           LEFT JOIN academic_teachers ht ON ht.id = ha.teacher_id
           WHERE c.active = true
             AND (
               ($2::boolean AND c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)))
               OR ($3::uuid IS NOT NULL AND ha.teacher_id = $3)
             )
           ORDER BY d.name ASC, c.name ASC"#,
    )
    .bind(actor)
    .bind(has_report_perm)
    .bind(teacher_id)
    .fetch_all(&mut *tx)
    .await?;

    if !has_report_perm && class_rows.is_empty() {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "report.homeroom_view",
            "denied",
            q.class_id,
        )
        .await?;
        return Ok(ReportOutcome::Forbidden);
    }

    let classes: Vec<Value> = class_rows
        .iter()
        .map(|r| {
            Ok(json!({
                "classId": r.try_get::<Uuid, _>("class_id")?,
                "className": r.try_get::<String, _>("class_name")?,
                "dormitoryName": r.try_get::<String, _>("dormitory_name")?,
                "trackName": r.try_get::<String, _>("track_name")?,
                "homeroomTeacherName": r.try_get::<Option<String>, _>("homeroom_teacher_name")?,
                "studentCount": r.try_get::<i64, _>("student_count")?
            }))
        })
        .collect::<Result<Vec<_>, sqlx::Error>>()?;

    let selected_id = if let Some(cid) = q.class_id {
        if !class_rows
            .iter()
            .any(|r| r.try_get::<Uuid, _>("class_id").ok() == Some(cid))
        {
            tx.rollback().await?;
            audit(
                pool,
                Some(actor),
                request,
                "report.homeroom_view",
                "denied",
                Some(cid),
            )
            .await?;
            return Ok(ReportOutcome::NotFound);
        }
        Some(cid)
    } else {
        class_rows
            .first()
            .and_then(|r| r.try_get::<Uuid, _>("class_id").ok())
    };

    let students = if let Some(cid) = selected_id {
        fetch_class_student_rows(&mut tx, cid, &month).await?
    } else {
        Vec::new()
    };

    sqlx::query(
        "INSERT INTO academic_report_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'report.homeroom_view','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(selected_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(ReportOutcome::Ok(json!({
        "month": month,
        "selectedClassId": selected_id,
        "classes": classes,
        "students": students
    })))
}

pub async fn export_student_monthly_pdf(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    student_id: Uuid,
    q: &MonthExportQuery,
) -> Result<ReportOutcome<(String, Vec<u8>)>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    let (has_report_perm, teacher_id) = actor_report_access(&mut tx, actor).await?;
    if !has_report_perm && teacher_id.is_none() {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "report.student_pdf_export",
            "denied",
            Some(student_id),
        )
        .await?;
        return Ok(ReportOutcome::Forbidden);
    }

    let month = match q.month.as_deref() {
        Some(m) => m.to_string(),
        None => current_jakarta_month(&mut tx).await?,
    };
    let month_start = format!("{month}-01");

    let student = sqlx::query(
        r#"SELECT s.id, s.name, s.nis, s.group_scope, d.name AS dormitory_name,
                  c.id AS class_id, c.name AS class_name, tr.id AS track_id, tr.name AS track_name,
                  COALESCE(NULLIF(tr.target_days, 0), 180) AS target_days
           FROM academic_students s
           LEFT JOIN academic_dormitories d ON d.id = s.dormitory_id
           LEFT JOIN academic_classes c ON c.id = s.class_id
           LEFT JOIN academic_tracks tr ON tr.id = c.track_id
           LEFT JOIN academic_class_homeroom_assignments ha ON ha.class_id = c.id AND ha.valid_to IS NULL
           WHERE s.id = $2
             AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = s.id)
             AND (
               ($3::boolean AND s.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)))
               OR ($4::uuid IS NOT NULL AND ha.teacher_id = $4)
             )"#,
    )
    .bind(actor)
    .bind(student_id)
    .bind(has_report_perm)
    .bind(teacher_id)
    .fetch_optional(&mut *tx)
    .await?;

    let Some(student) = student else {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "report.student_pdf_export",
            "denied",
            Some(student_id),
        )
        .await?;
        return Ok(ReportOutcome::NotFound);
    };

    let name: String = student.try_get("name")?;
    let nis: String = student.try_get("nis")?;
    let group_scope: String = student.try_get("group_scope")?;
    let dorm_name: Option<String> = student.try_get("dormitory_name")?;
    let class_name: Option<String> = student.try_get("class_name")?;
    let track_id: Option<Uuid> = student.try_get("track_id")?;
    let track_name: Option<String> = student.try_get("track_name")?;

    let (p, s, pm, a): (i64, i64, i64, i64) = sqlx::query_as(
        r#"WITH att AS (
             SELECT r.status FROM academic_attendance_records r
             JOIN academic_attendance_sessions ses ON ses.id = r.session_id
             WHERE r.student_id = $1 AND ses.attendance_date >= $2::text::date AND ses.attendance_date < ($2::text::date + INTERVAL '1 month')::date
             UNION ALL
             SELECT r.status FROM academic_legacy_attendance_records r
             WHERE r.student_id = $1 AND r.source_date_key::date >= $2::text::date AND r.source_date_key::date < ($2::text::date + INTERVAL '1 month')::date
           )
           SELECT
             COUNT(*) FILTER (WHERE status='PRESENT'),
             COUNT(*) FILTER (WHERE status='SICK'),
             COUNT(*) FILTER (WHERE status='PERMIT'),
             COUNT(*) FILTER (WHERE status='ABSENT')
           FROM att"#,
    )
    .bind(student_id)
    .bind(&month_start)
    .fetch_one(&mut *tx)
    .await?;

    let (passed_sks, total_sks): (i64, i64) = if let Some(tid) = track_id {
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

    let total_att = p + s + pm + a;
    let lines = vec![
        format!("Periode: {month}"),
        format!("Nama Santri: {name}"),
        format!("NIS: {nis} ({group_scope})"),
        format!(
            "Asrama: {} | Kelas: {} | Fan: {}",
            dorm_name.as_deref().unwrap_or("-"),
            class_name.as_deref().unwrap_or("-"),
            track_name.as_deref().unwrap_or("-")
        ),
        String::new(),
        "--- Ringkasan Kehadiran Bulanan ---".to_string(),
        format!("Hadir: {p} | Sakit: {s} | Izin: {pm} | Alpa: {a}"),
        format!(
            "Total Pertemuan: {total_att} | Persentase Hadir: {}%",
            domain::percent_1dp(p, total_att)
        ),
        String::new(),
        "--- Ringkasan Progres SKS ---".to_string(),
        format!(
            "SKS Lulus: {} / {} ({}%)",
            passed_sks.min(total_sks),
            total_sks,
            domain::percent_1dp(passed_sks.min(total_sks), total_sks)
        ),
    ];

    let pdf = export::build_simple_pdf("SIGAP - Rapor Bulanan Akademik Santri", &lines);
    let safe_nis: String = nis
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    let filename = format!(
        "rapor-{}-{month}.pdf",
        if safe_nis.is_empty() {
            "santri"
        } else {
            &safe_nis
        }
    );

    sqlx::query(
        "INSERT INTO academic_report_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'report.student_pdf_export','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(student_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(ReportOutcome::Ok((filename, pdf)))
}

pub async fn export_homeroom_zip(
    pool: &PgPool,
    actor: Uuid,
    request: Uuid,
    class_id: Uuid,
    q: &MonthExportQuery,
) -> Result<ReportOutcome<(String, Vec<u8>)>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    let (has_report_perm, teacher_id) = actor_report_access(&mut tx, actor).await?;
    if !has_report_perm && teacher_id.is_none() {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "report.homeroom_zip_export",
            "denied",
            Some(class_id),
        )
        .await?;
        return Ok(ReportOutcome::Forbidden);
    }

    let month = match q.month.as_deref() {
        Some(m) => m.to_string(),
        None => current_jakarta_month(&mut tx).await?,
    };

    let cls = sqlx::query(
        r#"SELECT c.name AS class_name, d.name AS dormitory_name, tr.name AS track_name
           FROM academic_classes c
           JOIN academic_dormitories d ON d.id = c.dormitory_id
           JOIN academic_tracks tr ON tr.id = c.track_id
           LEFT JOIN academic_class_homeroom_assignments ha ON ha.class_id = c.id AND ha.valid_to IS NULL
           WHERE c.id = $2
             AND (
               ($3::boolean AND c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1)))
               OR ($4::uuid IS NOT NULL AND ha.teacher_id = $4)
             )"#,
    )
    .bind(actor)
    .bind(class_id)
    .bind(has_report_perm)
    .bind(teacher_id)
    .fetch_optional(&mut *tx)
    .await?;

    let Some(cls) = cls else {
        tx.rollback().await?;
        audit(
            pool,
            Some(actor),
            request,
            "report.homeroom_zip_export",
            "denied",
            Some(class_id),
        )
        .await?;
        return Ok(ReportOutcome::NotFound);
    };

    let class_name: String = cls.try_get("class_name")?;
    let dorm_name: String = cls.try_get("dormitory_name")?;
    let track_name: String = cls.try_get("track_name")?;
    let students = fetch_class_student_rows(&mut tx, class_id, &month).await?;

    let mut entries = Vec::with_capacity(students.len());
    for (idx, st) in students.iter().enumerate() {
        let name = st["studentName"].as_str().unwrap_or("-");
        let nis = st["studentNis"].as_str().unwrap_or("-");
        let p = st["present"].as_i64().unwrap_or(0);
        let s = st["sick"].as_i64().unwrap_or(0);
        let pm = st["permit"].as_i64().unwrap_or(0);
        let a = st["absent"].as_i64().unwrap_or(0);
        let att_pct = st["attendancePercent"].as_f64().unwrap_or(0.0);
        let passed = st["passedSks"].as_i64().unwrap_or(0);
        let total = st["totalTrackSks"].as_i64().unwrap_or(0);
        let comp = st["completionPercent"].as_f64().unwrap_or(0.0);
        let tstatus = st["targetStatus"].as_str().unwrap_or("AMAN");

        let lines = vec![
            format!("Periode: {month}"),
            format!("Nama Santri: {name} (NIS {nis})"),
            format!("Asrama: {dorm_name} | Kelas: {class_name} | Fan: {track_name}"),
            String::new(),
            format!("Kehadiran: Hadir {p}, Sakit {s}, Izin {pm}, Alpa {a} ({att_pct}%)"),
            format!("Progres SKS: {passed} / {total} ({comp}%) | Status Target: {tstatus}"),
        ];
        let pdf = export::build_simple_pdf("SIGAP - Rapor Bulanan Akademik Santri", &lines);
        let safe_nis: String = nis
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
            .collect();
        entries.push((
            format!(
                "{:03}-rapor-{}-{month}.pdf",
                idx + 1,
                if safe_nis.is_empty() {
                    "santri"
                } else {
                    &safe_nis
                }
            ),
            pdf,
        ));
    }

    let zip = export::build_stored_zip(&entries);
    let safe_cls: String = class_name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    let filename = format!(
        "rapor-kelas-{}-{month}.zip",
        if safe_cls.is_empty() {
            "kelas"
        } else {
            &safe_cls
        }
    );

    sqlx::query(
        "INSERT INTO academic_report_audit_events(id,actor_id,request_id,action,outcome,target_id) VALUES($1,$2,$3,'report.homeroom_zip_export','success',$4)",
    )
    .bind(Uuid::new_v4())
    .bind(actor)
    .bind(request)
    .bind(class_id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(ReportOutcome::Ok((filename, zip)))
}

use super::{
    application::{
        HomeroomReportQuery, MonthExportQuery, StudentMonthlyPdfQuery,
        ValidatedAttendanceReportQuery, ValidatedProgressReportQuery,
    },
    domain, export,
};
use serde_json::{Value, json};
use sqlx::{PgPool, Row};
use std::collections::BTreeMap;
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
    q: &ValidatedProgressReportQuery,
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
             AND (cardinality($2::uuid[]) = 0 OR d.id = ANY($2::uuid[]))
             AND ($3::uuid IS NULL OR tr.id = $3)"#,
    )
    .bind(actor)
    .bind(&q.dormitory_ids)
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
        r#"WITH bounds AS (
             SELECT
               $2::text::date AS m_start_date,
               ($2::text::date + INTERVAL '1 month')::date AS m_next_date,
               $2::text::date::timestamp AS m_start_ts,
               ($2::text::date + INTERVAL '1 month')::timestamp AS m_next_ts,
               (($2::text::date + INTERVAL '1 month')::timestamp AT TIME ZONE 'Asia/Jakarta') AS m_next_utc
           ),
           track_info AS (
             SELECT c.track_id, COALESCE(NULLIF(tr.target_days, 0), 180) AS target_days,
                    (SELECT COUNT(DISTINCT COALESCE(v.sks_key, v.id::text))
                     FROM academic_sks_versions v, bounds b
                     WHERE v.track_id = c.track_id
                       AND v.deleted_at IS NULL
                       AND v.valid_from < b.m_next_ts
                       AND (v.valid_to IS NULL OR v.valid_to >= b.m_start_ts)) AS total_sks
             FROM academic_classes c
             JOIN academic_tracks tr ON tr.id = c.track_id
             WHERE c.id = $1
           ),
           hist_members AS (
             SELECT DISTINCT ON (ch.student_id)
               ch.student_id, ch.start_at, ch.end_at
             FROM academic_student_class_history ch, bounds b
             WHERE ch.class_id = $1
               AND ch.start_at < b.m_next_ts
               AND (ch.end_at IS NULL OR ch.end_at >= b.m_start_ts)
             ORDER BY ch.student_id, ch.start_at ASC, ch.id ASC
           ),
           fallback_members AS (
             SELECT st.id AS student_id, b.m_start_ts AS start_at, NULL::timestamp AS end_at
             FROM academic_students st, bounds b
             WHERE st.class_id = $1
               AND st.status = 'ACTIVE'
               AND to_char(clock_timestamp() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') = to_char(b.m_start_date, 'YYYY-MM')
               AND NOT EXISTS (SELECT 1 FROM academic_student_class_history ch WHERE ch.student_id = st.id)
           ),
           class_members AS (
             SELECT student_id, start_at, end_at FROM hist_members
             UNION ALL
             SELECT student_id, start_at, end_at FROM fallback_members
           ),
           att AS (
             SELECT r.student_id, r.status
             FROM academic_attendance_records r
             JOIN academic_attendance_sessions ses ON ses.id = r.session_id
             CROSS JOIN bounds b
             WHERE ses.class_id = $1
               AND ses.attendance_date >= b.m_start_date
               AND ses.attendance_date < b.m_next_date
             UNION ALL
             SELECT r.student_id, r.status
             FROM academic_legacy_attendance_records r
             JOIN academic_schedule_versions v ON v.id = r.schedule_id
             CROSS JOIN bounds b
             WHERE v.class_id = $1
               AND r.source_date_key::date >= b.m_start_date
               AND r.source_date_key::date < b.m_next_date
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
             CROSS JOIN bounds b
             WHERE er.passed = true
               AND r.status <> 'CANCELLED'
               AND COALESCE(r.scheduled_at, r.created_at) < b.m_next_utc
               AND er.graded_at < b.m_next_utc
             GROUP BY r.student_id
           )
           SELECT
             st.id AS student_id, st.name AS student_name, st.nis AS student_nis,
             COALESCE(aa.p, 0) AS p, COALESCE(aa.s, 0) AS s, COALESCE(aa.pm, 0) AS pm, COALESCE(aa.a, 0) AS a,
             COALESCE(pa.passed_sks, 0) AS passed_sks,
             ti.total_sks,
             ti.target_days,
             GREATEST(
               0,
               EXTRACT(
                 DAY FROM (
                   LEAST(
                     COALESCE(cm.end_at, b.m_next_ts - INTERVAL '1 second'),
                     b.m_next_ts - INTERVAL '1 second',
                     (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')
                   ) - cm.start_at
                 )
               )::bigint
             ) AS days_studied
           FROM class_members cm
           JOIN academic_students st ON st.id = cm.student_id
           CROSS JOIN track_info ti
           CROSS JOIN bounds b
           LEFT JOIN att_agg aa ON aa.student_id = st.id
           LEFT JOIN passed_agg pa ON pa.student_id = st.id
           WHERE NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = st.id)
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

    let month_start = format!("{month}-01");
    let class_rows = sqlx::query(
        r#"WITH bounds AS (
             SELECT
               $4::text::date::timestamp AS m_start_ts,
               ($4::text::date + INTERVAL '1 month')::timestamp AS m_next_ts,
               (to_char(clock_timestamp() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM') = to_char($4::text::date, 'YYYY-MM')) AS is_current_month
           )
           SELECT c.id AS class_id, c.name AS class_name, d.name AS dormitory_name, tr.name AS track_name,
                  ht.name AS homeroom_teacher_name,
                  (
                    SELECT COUNT(*) FROM (
                      SELECT DISTINCT ch.student_id
                      FROM academic_student_class_history ch, bounds b
                      WHERE ch.class_id = c.id
                        AND ch.start_at < b.m_next_ts
                        AND (ch.end_at IS NULL OR ch.end_at >= b.m_start_ts)
                        AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = ch.student_id)
                      UNION
                      SELECT st.id
                      FROM academic_students st, bounds b
                      WHERE b.is_current_month
                        AND st.class_id = c.id
                        AND st.status = 'ACTIVE'
                        AND NOT EXISTS(SELECT 1 FROM academic_student_class_history ch2 WHERE ch2.student_id = st.id)
                        AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = st.id)
                    ) m
                  ) AS student_count
           FROM academic_classes c
           CROSS JOIN bounds b
           JOIN academic_dormitories d ON d.id = c.dormitory_id
           JOIN academic_tracks tr ON tr.id = c.track_id
           LEFT JOIN academic_class_homeroom_assignments ha ON ha.class_id = c.id AND ha.valid_to IS NULL
           LEFT JOIN academic_teachers ht ON ht.id = ha.teacher_id
           WHERE (
               c.active = true
               OR EXISTS(
                 SELECT 1 FROM academic_student_class_history ch
                 WHERE ch.class_id = c.id
                   AND ch.start_at < b.m_next_ts
                   AND (ch.end_at IS NULL OR ch.end_at >= b.m_start_ts)
               )
             )
             AND c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
             AND (
               $2::boolean
               OR ($3::uuid IS NOT NULL AND ha.teacher_id = $3)
             )
           ORDER BY d.name ASC, c.name ASC"#,
    )
    .bind(actor)
    .bind(has_report_perm)
    .bind(teacher_id)
    .bind(&month_start)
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
    q: &StudentMonthlyPdfQuery,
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
        r#"WITH bounds AS (
             SELECT
               $5::text::date::timestamp AS m_start_ts,
               ($5::text::date + INTERVAL '1 month')::timestamp AS m_next_ts,
               (to_char((clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM') = substr($5::text, 1, 7)) AS is_current_month
           ),
           hist_cls AS (
             SELECT ch.class_id
             FROM academic_student_class_history ch, bounds b
             WHERE ch.student_id = $2
               AND ($6::uuid IS NULL OR ch.class_id = $6)
               AND ch.start_at < b.m_next_ts
               AND (ch.end_at IS NULL OR ch.end_at >= b.m_start_ts)
             ORDER BY ch.start_at DESC, ch.id DESC
             LIMIT 1
           ),
           resolved AS (
             SELECT
               s.id,
               s.nis,
               s.dormitory_id,
               CASE
                 WHEN $6::uuid IS NOT NULL THEN
                   CASE
                     WHEN EXISTS(SELECT 1 FROM hist_cls) THEN $6::uuid
                     WHEN (SELECT is_current_month FROM bounds)
                       AND s.class_id = $6::uuid
                       AND s.status = 'ACTIVE'
                       AND NOT EXISTS(SELECT 1 FROM academic_student_class_history ch2 WHERE ch2.student_id = s.id)
                     THEN $6::uuid
                     ELSE NULL
                   END
                 ELSE COALESCE((SELECT class_id FROM hist_cls), s.class_id)
               END AS resolved_class_id
             FROM academic_students s
             WHERE s.id = $2
               AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = s.id)
           )
           SELECT r.id, r.nis, r.resolved_class_id
           FROM resolved r
           LEFT JOIN academic_classes rc ON rc.id = r.resolved_class_id
           LEFT JOIN academic_class_homeroom_assignments ha
             ON ha.class_id = rc.id
             AND ha.valid_to IS NULL
           WHERE ($6::uuid IS NULL OR r.resolved_class_id IS NOT NULL)
             AND COALESCE(rc.dormitory_id, r.dormitory_id) IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
             AND (
               $3::boolean
               OR ($4::uuid IS NOT NULL AND ha.teacher_id = $4)
             )"#,
    )
    .bind(actor)
    .bind(student_id)
    .bind(has_report_perm)
    .bind(teacher_id)
    .bind(&month_start)
    .bind(q.class_id)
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

    let nis: String = student.try_get("nis")?;
    let resolved_class_id: Option<Uuid> = student.try_get("resolved_class_id")?;
    let pdf =
        build_detailed_student_pdf_bytes(&mut tx, student_id, resolved_class_id, &month).await?;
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

fn short_status_code(status: &str) -> &'static str {
    match status {
        "PRESENT" => "H",
        "SICK" => "S",
        "PERMIT" => "I",
        "ABSENT" => "A",
        _ => "?",
    }
}

async fn build_detailed_student_pdf_bytes(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    student_id: Uuid,
    class_id_override: Option<Uuid>,
    month: &str,
) -> Result<Vec<u8>, sqlx::Error> {
    let month_start = format!("{month}-01");

    let info = sqlx::query(
        r#"WITH bounds AS (
             SELECT
               $3::text::date::timestamp AS m_start_ts,
               ($3::text::date + INTERVAL '1 month')::timestamp AS m_next_ts
           ),
           hist AS (
             SELECT ch.class_id, ch.start_at, ch.end_at
             FROM academic_student_class_history ch, bounds b
             WHERE ch.student_id = $1
               AND ($2::uuid IS NULL OR ch.class_id = $2)
               AND ch.start_at < b.m_next_ts
               AND (ch.end_at IS NULL OR ch.end_at >= b.m_start_ts)
             ORDER BY ch.start_at DESC, ch.id DESC
             LIMIT 1
           )
           SELECT
             s.name, s.nis, s.group_scope, d.name AS dormitory_name,
             c.id AS class_id, c.name AS class_name,
             tr.id AS track_id, tr.name AS track_name,
             (
               SELECT ht.name
               FROM academic_class_homeroom_assignments ha
               JOIN academic_teachers ht ON ht.id = ha.teacher_id
               WHERE ha.class_id = c.id AND ha.valid_to IS NULL
               ORDER BY ha.valid_from DESC, ha.id DESC
               LIMIT 1
             ) AS homeroom_teacher_name,
             to_char((clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS printed_date,
             COALESCE(NULLIF(tr.target_days, 0), 180) AS target_days,
             GREATEST(
               0,
               EXTRACT(
                 DAY FROM (
                   LEAST(
                     COALESCE((SELECT end_at FROM hist), b.m_next_ts - INTERVAL '1 second'),
                     b.m_next_ts - INTERVAL '1 second',
                     (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')
                   ) - COALESCE((SELECT start_at FROM hist), b.m_start_ts)
                 )
               )::bigint
             ) AS days_studied
           FROM academic_students s
           CROSS JOIN bounds b
           LEFT JOIN academic_classes c ON c.id = COALESCE($2, (SELECT class_id FROM hist), s.class_id)
           LEFT JOIN academic_dormitories d ON d.id = COALESCE(c.dormitory_id, s.dormitory_id)
           LEFT JOIN academic_tracks tr ON tr.id = c.track_id
           WHERE s.id = $1"#,
    )
    .bind(student_id)
    .bind(class_id_override)
    .bind(&month_start)
    .fetch_one(&mut **tx)
    .await?;

    let name: String = info.try_get("name")?;
    let nis: String = info.try_get("nis")?;
    let group_scope: String = info.try_get("group_scope")?;
    let dorm_name: Option<String> = info.try_get("dormitory_name")?;
    let class_id: Option<Uuid> = info.try_get("class_id")?;
    let class_name: Option<String> = info.try_get("class_name")?;
    let track_id: Option<Uuid> = info.try_get("track_id")?;
    let track_name: Option<String> = info.try_get("track_name")?;
    let homeroom_teacher_name: Option<String> = info.try_get("homeroom_teacher_name")?;
    let printed_date: String = info.try_get("printed_date")?;
    let target_days: i32 = info.try_get("target_days")?;
    let days_studied: i64 = info.try_get("days_studied")?;

    // Attendance records per date & slot for the month (operational + legacy)
    let att_rows = sqlx::query(
        r#"WITH bounds AS (
             SELECT
               $3::text::date AS m_start_date,
               ($3::text::date + INTERVAL '1 month')::date AS m_next_date
           )
           SELECT to_char(ses.attendance_date, 'YYYY-MM-DD') AS att_date,
                  ses.slot_number AS slot_num,
                  r.status
           FROM academic_attendance_records r
           JOIN academic_attendance_sessions ses ON ses.id = r.session_id
           CROSS JOIN bounds b
           WHERE r.student_id = $1
             AND ($2::uuid IS NULL OR ses.class_id = $2)
             AND ses.attendance_date >= b.m_start_date
             AND ses.attendance_date < b.m_next_date
           UNION ALL
           SELECT r.source_date_key AS att_date,
                  COALESCE(sl.slot_number, 0) AS slot_num,
                  r.status
           FROM academic_legacy_attendance_records r
           JOIN academic_schedule_versions v ON v.id = r.schedule_id
           LEFT JOIN academic_schedule_slots sl ON sl.id = v.slot_id
           CROSS JOIN bounds b
           WHERE r.student_id = $1
             AND ($2::uuid IS NULL OR v.class_id = $2)
             AND r.source_date_key::date >= b.m_start_date
             AND r.source_date_key::date < b.m_next_date
           ORDER BY att_date ASC, slot_num ASC"#,
    )
    .bind(student_id)
    .bind(class_id)
    .bind(&month_start)
    .fetch_all(&mut **tx)
    .await?;

    let mut p = 0i64;
    let mut s = 0i64;
    let mut pm = 0i64;
    let mut a = 0i64;
    let mut by_date: BTreeMap<String, Vec<(i32, &'static str)>> = BTreeMap::new();
    for r in att_rows {
        let dt: String = r.try_get("att_date")?;
        let slot: i32 = r.try_get("slot_num")?;
        let status: String = r.try_get("status")?;
        match status.as_str() {
            "PRESENT" => p += 1,
            "SICK" => s += 1,
            "PERMIT" => pm += 1,
            "ABSENT" => a += 1,
            _ => {}
        }
        by_date
            .entry(dt)
            .or_default()
            .push((slot, short_status_code(&status)));
    }

    // Detailed SKS & exam results bounded to end of report month
    let sks_rows = if let Some(tid) = track_id {
        sqlx::query(
            r#"WITH bounds AS (
                 SELECT
                   $3::text::date::timestamp AS m_start_ts,
                   ($3::text::date + INTERVAL '1 month')::timestamp AS m_next_ts,
                   (($3::text::date + INTERVAL '1 month')::timestamp AT TIME ZONE 'Asia/Jakarta') AS m_next_utc
               ),
               valid_sks AS (
                 SELECT DISTINCT ON (COALESCE(v.sks_key, v.id::text))
                   v.id, COALESCE(v.sks_key, v.id::text) AS logical_key,
                   v.name, v.passing_grade
                 FROM academic_sks_versions v, bounds b
                 WHERE v.track_id = $2
                   AND v.deleted_at IS NULL
                   AND v.valid_from < b.m_next_ts
                   AND (v.valid_to IS NULL OR v.valid_to >= b.m_start_ts)
                 ORDER BY COALESCE(v.sks_key, v.id::text), v.valid_from DESC, v.id DESC
               )
               SELECT
                 vs.name AS sks_name,
                 vs.passing_grade::double precision AS kkm,
                 latest.score,
                 latest.passed
               FROM valid_sks vs
               CROSS JOIN bounds b
               LEFT JOIN LATERAL (
                 SELECT er.score, er.passed
                 FROM academic_exam_results er
                 JOIN academic_exam_registrations r ON r.id = er.registration_id
                 JOIN academic_sks_versions sv ON sv.id = r.sks_version_id
                 WHERE r.student_id = $1
                   AND COALESCE(sv.sks_key, sv.id::text) = vs.logical_key
                   AND r.status <> 'CANCELLED'
                   AND COALESCE(r.scheduled_at, r.created_at) < b.m_next_utc
                   AND er.graded_at < b.m_next_utc
                 ORDER BY er.passed DESC, er.graded_at DESC
                 LIMIT 1
               ) latest ON true
               ORDER BY vs.name ASC"#,
        )
        .bind(student_id)
        .bind(tid)
        .bind(&month_start)
        .fetch_all(&mut **tx)
        .await?
    } else {
        Vec::new()
    };

    let total_sks = sks_rows.len() as i64;
    let mut passed_sks = 0i64;
    let mut pdf_sks_rows = Vec::with_capacity(sks_rows.len());
    for r in &sks_rows {
        let sks_name: String = r.try_get("sks_name")?;
        let kkm: f64 = r.try_get("kkm")?;
        let score: Option<f64> = r.try_get("score")?;
        let passed: Option<bool> = r.try_get("passed")?;
        if passed == Some(true) {
            passed_sks += 1;
        }
        pdf_sks_rows.push(export::ReportSksRow {
            sks_name,
            kkm,
            score,
            passed,
        });
    }

    let total_att = p + s + pm + a;
    let target_status = domain::target_status(days_studied, i64::from(target_days));
    let attendance_days: Vec<export::ReportAttendanceDayRow> = by_date
        .into_iter()
        .map(|(date, slots)| export::ReportAttendanceDayRow { date, slots })
        .collect();

    let pdf_data = export::StudentReportPdfData {
        month: month.to_string(),
        period_label: export::format_indonesian_month(month),
        printed_date_label: export::format_indonesian_date(&printed_date),
        student_name: name,
        nis,
        group_scope,
        dormitory_name: dorm_name,
        class_name,
        track_name,
        homeroom_teacher_name,
        days_studied,
        target_days,
        target_status,
        present: p,
        sick: s,
        permit: pm,
        absent: a,
        attendance_percent: domain::percent_1dp(p, total_att),
        passed_sks,
        total_sks,
        sks_percent: domain::percent_1dp(passed_sks, total_sks),
        sks_rows: pdf_sks_rows,
        attendance_days,
    };

    Ok(export::build_formal_student_report_pdf(&pdf_data))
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
             AND c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
             AND (
               $3::boolean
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
    let students = fetch_class_student_rows(&mut tx, class_id, &month).await?;

    let mut entries = Vec::with_capacity(students.len());
    for (idx, st) in students.iter().enumerate() {
        let Some(sid_str) = st["studentId"].as_str() else {
            continue;
        };
        let Ok(sid) = Uuid::parse_str(sid_str) else {
            continue;
        };
        let nis = st["studentNis"].as_str().unwrap_or("-");
        let pdf = build_detailed_student_pdf_bytes(&mut tx, sid, Some(class_id), &month).await?;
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

pub async fn dashboard_summary(pool: &PgPool, actor: Uuid) -> Result<Option<Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;

    let enabled: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users WHERE id = $1 AND enabled)")
            .bind(actor)
            .fetch_one(&mut *tx)
            .await?;
    if !enabled {
        return Ok(None);
    }

    let today: String = sqlx::query_scalar(
        "SELECT to_char(clock_timestamp() AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD')",
    )
    .fetch_one(&mut *tx)
    .await?;

    let perms: Vec<(String, String)> = sqlx::query_as(
        "SELECT ap.resource, ap.action FROM access_effective_permissions($1) ep JOIN access_permissions ap ON ap.id = ep.permission_id",
    )
    .bind(actor)
    .fetch_all(&mut *tx)
    .await?;

    let has_perm = |resource: &str, action: &str| -> bool {
        perms.iter().any(|(r, a)| r == resource && a == action)
    };

    let can_monitor = has_perm("attendance", "monitor");
    let can_take_attendance =
        can_monitor || has_perm("attendance", "view") || has_perm("teacher.schedule", "view");

    let attendance = if can_take_attendance {
        let (total, saved): (i64, i64) = if can_monitor {
            sqlx::query_as(
                r#"WITH today_sched AS (
                  SELECT v.id, c.id AS class_id, sl.slot_number
                  FROM academic_schedule_versions v
                  JOIN academic_classes c ON c.id = v.class_id
                  JOIN academic_schedule_slots sl ON sl.id = v.slot_id
                  WHERE v.active
                    AND c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
                    AND v.day_of_week = EXTRACT(DOW FROM (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date)::int
                    AND (v.valid_to IS NULL OR v.valid_to > v.valid_from)
                    AND (CASE WHEN v.time_basis='LEGACY_UTC' THEN v.valid_from AT TIME ZONE 'UTC' ELSE v.valid_from AT TIME ZONE 'Asia/Jakarta' END) < (((clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date+1)::timestamp AT TIME ZONE 'Asia/Jakarta')
                    AND (v.valid_to IS NULL OR (CASE WHEN v.time_basis='LEGACY_UTC' THEN v.valid_to AT TIME ZONE 'UTC' ELSE v.valid_to AT TIME ZONE 'Asia/Jakarta' END) >= ((clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date::timestamp AT TIME ZONE 'Asia/Jakarta'))
                )
                SELECT
                  count(*),
                  count(*) FILTER (WHERE EXISTS(
                    SELECT 1 FROM academic_attendance_sessions a
                    WHERE a.attendance_date = (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date
                      AND a.class_id = today_sched.class_id
                      AND a.slot_number = today_sched.slot_number
                  ) OR EXISTS(
                    SELECT 1 FROM academic_legacy_attendance_records a
                    JOIN academic_schedule_versions av ON av.id = a.schedule_id
                    JOIN academic_schedule_slots asl ON asl.id = av.slot_id
                    WHERE av.class_id = today_sched.class_id
                      AND asl.slot_number = today_sched.slot_number
                      AND a.source_date_key = $2
                  ))
                FROM today_sched"#,
            )
            .bind(actor)
            .bind(&today)
            .fetch_one(&mut *tx)
            .await?
        } else {
            sqlx::query_as(
                r#"WITH today_sched AS (
                  SELECT v.id, c.id AS class_id, sl.slot_number
                  FROM academic_schedule_versions v
                  JOIN academic_classes c ON c.id = v.class_id
                  JOIN academic_schedule_slots sl ON sl.id = v.slot_id
                  JOIN academic_teachers primary_t ON primary_t.id = v.teacher_id
                  LEFT JOIN academic_teachers my_t ON my_t.user_id = $1 AND my_t.active
                  WHERE v.active
                    AND primary_t.active
                    AND c.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
                    AND v.day_of_week = EXTRACT(DOW FROM (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date)::int
                    AND (v.valid_to IS NULL OR v.valid_to > v.valid_from)
                    AND (CASE WHEN v.time_basis='LEGACY_UTC' THEN v.valid_from AT TIME ZONE 'UTC' ELSE v.valid_from AT TIME ZONE 'Asia/Jakarta' END) < (((clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date+1)::timestamp AT TIME ZONE 'Asia/Jakarta')
                    AND (v.valid_to IS NULL OR (CASE WHEN v.time_basis='LEGACY_UTC' THEN v.valid_to AT TIME ZONE 'UTC' ELSE v.valid_to AT TIME ZONE 'Asia/Jakarta' END) >= ((clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date::timestamp AT TIME ZONE 'Asia/Jakarta'))
                    AND my_t.id IS NOT NULL
                    AND (
                      my_t.id = v.teacher_id
                      OR EXISTS(
                        SELECT 1 FROM academic_teacher_substitute_pairs p
                        WHERE p.primary_teacher_id = v.teacher_id
                          AND p.substitute_teacher_id = my_t.id
                          AND p.valid_from <= clock_timestamp()
                          AND (p.valid_to IS NULL OR p.valid_to > clock_timestamp())
                      )
                    )
                )
                SELECT
                  count(*),
                  count(*) FILTER (WHERE EXISTS(
                    SELECT 1 FROM academic_attendance_sessions a
                    WHERE a.attendance_date = (clock_timestamp() AT TIME ZONE 'Asia/Jakarta')::date
                      AND a.class_id = today_sched.class_id
                      AND a.slot_number = today_sched.slot_number
                  ) OR EXISTS(
                    SELECT 1 FROM academic_legacy_attendance_records a
                    JOIN academic_schedule_versions av ON av.id = a.schedule_id
                    JOIN academic_schedule_slots asl ON asl.id = av.slot_id
                    WHERE av.class_id = today_sched.class_id
                      AND asl.slot_number = today_sched.slot_number
                      AND a.source_date_key = $2
                  ))
                FROM today_sched"#,
            )
            .bind(actor)
            .bind(&today)
            .fetch_one(&mut *tx)
            .await?
        };
        json!({
            "todayTotalSchedules": total,
            "todaySavedSchedules": saved,
            "todayOpenSchedules": (total - saved).max(0),
            "scopeMode": if can_monitor { "MONITOR" } else { "SELF" }
        })
    } else {
        Value::Null
    };

    let security = if has_perm("security.gate", "view") {
        let (active_out, overdue): (i64, i64) = sqlx::query_as(
            r#"SELECT
              count(*) FILTER (WHERE returned_at IS NULL),
              count(*) FILTER (WHERE returned_at IS NULL AND expected_return_at IS NOT NULL AND expected_return_at < clock_timestamp())
            FROM security_gate_passes
            WHERE dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))"#,
        )
        .bind(actor)
        .fetch_one(&mut *tx)
        .await?;
        json!({
            "activeOutCount": active_out,
            "overdueCount": overdue
        })
    } else {
        Value::Null
    };

    let health = if has_perm("health.visit", "view") {
        let (active_visits, inpatient): (i64, i64) = sqlx::query_as(
            r#"SELECT
              count(*) FILTER (WHERE returned_at IS NULL),
              count(*) FILTER (WHERE returned_at IS NULL AND is_inpatient)
            FROM health_visits
            WHERE dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))"#,
        )
        .bind(actor)
        .fetch_one(&mut *tx)
        .await?;
        json!({
            "activeVisitCount": active_visits,
            "inpatientCount": inpatient
        })
    } else {
        Value::Null
    };

    let exams = if has_perm("academic.registration-test", "view") {
        let pending: i64 = sqlx::query_scalar(
            r#"SELECT count(*)
            FROM academic_exam_registrations r
            JOIN academic_students s ON s.id = r.student_id
            WHERE r.status = 'PENDING'
              AND s.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))"#,
        )
        .bind(actor)
        .fetch_one(&mut *tx)
        .await?;
        json!({
            "pendingRegistrationCount": pending
        })
    } else {
        Value::Null
    };

    let students = if has_perm("student", "view") {
        let active_students: i64 = sqlx::query_scalar(
            r#"SELECT count(*)
            FROM academic_students s
            WHERE s.status = 'ACTIVE'
              AND s.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))
              AND NOT EXISTS(SELECT 1 FROM academic_migration_excluded_students x WHERE x.student_id = s.id)"#,
        )
        .bind(actor)
        .fetch_one(&mut *tx)
        .await?;
        json!({
            "activeStudentCount": active_students
        })
    } else {
        Value::Null
    };

    tx.commit().await?;
    Ok(Some(json!({
        "date": today,
        "attendance": attendance,
        "security": security,
        "health": health,
        "exams": exams,
        "students": students
    })))
}

use super::{
    application::{
        AttendanceReportQuery, HomeroomReportQuery, MonthExportQuery, ProgressReportQuery,
        StudentMonthlyPdfQuery,
    },
    infrastructure::{self as db, ReportOutcome},
};
use crate::{
    app::AppState,
    shared::{auth, observability::RequestId},
};
use axum::{
    Extension, Json,
    extract::{
        Path, Query, State,
        rejection::{PathRejection, QueryRejection},
    },
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};
use uuid::Uuid;

fn respond_json(status: StatusCode, body: Value) -> Response {
    let mut r = (status, Json(body)).into_response();
    r.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    r
}

fn error(status: StatusCode, id: &RequestId, code: &str, message: &str) -> Response {
    respond_json(
        status,
        json!({"error":{"code":code,"message":message,"details":[]},"meta":{"requestId":id.0}}),
    )
}

fn respond_binary(content_type: &'static str, filename: &str, bytes: Vec<u8>) -> Response {
    let mut r = (StatusCode::OK, bytes).into_response();
    r.headers_mut()
        .insert(header::CONTENT_TYPE, HeaderValue::from_static(content_type));
    r.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    if let Ok(disp) = HeaderValue::from_str(&format!("attachment; filename=\"{filename}\"")) {
        r.headers_mut().insert(header::CONTENT_DISPOSITION, disp);
    }
    r
}

fn request(id: &RequestId) -> Uuid {
    Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4())
}

pub async fn attendance(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    query: Result<Query<AttendanceReportQuery>, QueryRejection>,
) -> Response {
    let actor = match auth::authenticate(&state.pool, &headers).await {
        Ok(Some(v)) => v,
        Ok(None) => {
            return error(
                StatusCode::UNAUTHORIZED,
                &id,
                "UNAUTHENTICATED",
                "Sesi tidak valid.",
            );
        }
        Err(_) => {
            return error(
                StatusCode::SERVICE_UNAVAILABLE,
                &id,
                "SERVICE_UNAVAILABLE",
                "Layanan belum siap.",
            );
        }
    };
    let Some(q) = query.ok().and_then(|Query(q)| q.validate()) else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_QUERY",
            "Rentang tanggal atau parameter tidak valid.",
        );
    };
    match db::attendance_report(&state.pool, actor, request(&id), &q).await {
        Ok(ReportOutcome::Ok(data)) => respond_json(
            StatusCode::OK,
            json!({"data": data, "meta": {"requestId": id.0}}),
        ),
        Ok(ReportOutcome::Forbidden) => {
            error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.")
        }
        Ok(ReportOutcome::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Data tidak ditemukan.",
        ),
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn academic_progress(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    query: Result<Query<ProgressReportQuery>, QueryRejection>,
) -> Response {
    let actor = match auth::authenticate(&state.pool, &headers).await {
        Ok(Some(v)) => v,
        Ok(None) => {
            return error(
                StatusCode::UNAUTHORIZED,
                &id,
                "UNAUTHENTICATED",
                "Sesi tidak valid.",
            );
        }
        Err(_) => {
            return error(
                StatusCode::SERVICE_UNAVAILABLE,
                &id,
                "SERVICE_UNAVAILABLE",
                "Layanan belum siap.",
            );
        }
    };
    let Some(q) = query.ok().and_then(|Query(q)| q.validate()) else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_QUERY",
            "Parameter tidak valid.",
        );
    };
    match db::academic_progress_report(&state.pool, actor, request(&id), &q).await {
        Ok(ReportOutcome::Ok(data)) => respond_json(
            StatusCode::OK,
            json!({"data": data, "meta": {"requestId": id.0}}),
        ),
        Ok(ReportOutcome::Forbidden) => {
            error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.")
        }
        Ok(ReportOutcome::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Data tidak ditemukan.",
        ),
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn homeroom(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    query: Result<Query<HomeroomReportQuery>, QueryRejection>,
) -> Response {
    let actor = match auth::authenticate(&state.pool, &headers).await {
        Ok(Some(v)) => v,
        Ok(None) => {
            return error(
                StatusCode::UNAUTHORIZED,
                &id,
                "UNAUTHENTICATED",
                "Sesi tidak valid.",
            );
        }
        Err(_) => {
            return error(
                StatusCode::SERVICE_UNAVAILABLE,
                &id,
                "SERVICE_UNAVAILABLE",
                "Layanan belum siap.",
            );
        }
    };
    let Ok(Query(q)) = query else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_QUERY",
            "Parameter tidak valid.",
        );
    };
    if !q.valid() {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_QUERY",
            "Format bulan harus YYYY-MM.",
        );
    }
    match db::homeroom_report(&state.pool, actor, request(&id), &q).await {
        Ok(ReportOutcome::Ok(data)) => respond_json(
            StatusCode::OK,
            json!({"data": data, "meta": {"requestId": id.0}}),
        ),
        Ok(ReportOutcome::Forbidden) => {
            error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.")
        }
        Ok(ReportOutcome::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Kelas tidak ditemukan dalam cakupan Anda.",
        ),
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn student_monthly_pdf(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
    query: Result<Query<StudentMonthlyPdfQuery>, QueryRejection>,
) -> Response {
    let actor = match auth::authenticate(&state.pool, &headers).await {
        Ok(Some(v)) => v,
        Ok(None) => {
            return error(
                StatusCode::UNAUTHORIZED,
                &id,
                "UNAUTHENTICATED",
                "Sesi tidak valid.",
            );
        }
        Err(_) => {
            return error(
                StatusCode::SERVICE_UNAVAILABLE,
                &id,
                "SERVICE_UNAVAILABLE",
                "Layanan belum siap.",
            );
        }
    };
    let (Ok(Path(student_id)), Ok(Query(q))) = (path, query) else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_QUERY",
            "Parameter tidak valid.",
        );
    };
    if !q.valid() {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_QUERY",
            "Format bulan harus YYYY-MM.",
        );
    }
    match db::export_student_monthly_pdf(&state.pool, actor, request(&id), student_id, &q).await {
        Ok(ReportOutcome::Ok((filename, bytes))) => {
            respond_binary("application/pdf", &filename, bytes)
        }
        Ok(ReportOutcome::Forbidden) => {
            error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.")
        }
        Ok(ReportOutcome::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Santri tidak ditemukan dalam cakupan Anda.",
        ),
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn homeroom_zip(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
    query: Result<Query<MonthExportQuery>, QueryRejection>,
) -> Response {
    let actor = match auth::authenticate(&state.pool, &headers).await {
        Ok(Some(v)) => v,
        Ok(None) => {
            return error(
                StatusCode::UNAUTHORIZED,
                &id,
                "UNAUTHENTICATED",
                "Sesi tidak valid.",
            );
        }
        Err(_) => {
            return error(
                StatusCode::SERVICE_UNAVAILABLE,
                &id,
                "SERVICE_UNAVAILABLE",
                "Layanan belum siap.",
            );
        }
    };
    let (Ok(Path(class_id)), Ok(Query(q))) = (path, query) else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_QUERY",
            "Parameter tidak valid.",
        );
    };
    if !q.valid() {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_QUERY",
            "Format bulan harus YYYY-MM.",
        );
    }
    match db::export_homeroom_zip(&state.pool, actor, request(&id), class_id, &q).await {
        Ok(ReportOutcome::Ok((filename, bytes))) => {
            respond_binary("application/zip", &filename, bytes)
        }
        Ok(ReportOutcome::Forbidden) => {
            error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.")
        }
        Ok(ReportOutcome::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Kelas tidak ditemukan dalam cakupan Anda.",
        ),
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn dashboard_summary(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
) -> Response {
    let actor = match auth::authenticate(&state.pool, &headers).await {
        Ok(Some(v)) => v,
        Ok(None) => {
            return error(
                StatusCode::UNAUTHORIZED,
                &id,
                "UNAUTHENTICATED",
                "Sesi tidak valid.",
            );
        }
        Err(_) => {
            return error(
                StatusCode::SERVICE_UNAVAILABLE,
                &id,
                "SERVICE_UNAVAILABLE",
                "Layanan belum siap.",
            );
        }
    };
    match db::dashboard_summary(&state.pool, actor).await {
        Ok(Some(data)) => respond_json(
            StatusCode::OK,
            json!({"data": data, "meta": {"requestId": id.0}}),
        ),
        Ok(None) => error(
            StatusCode::UNAUTHORIZED,
            &id,
            "UNAUTHENTICATED",
            "Sesi tidak valid.",
        ),
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

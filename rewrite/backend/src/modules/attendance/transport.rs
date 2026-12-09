use super::application::{
    self, Context, Repository, SubmitFailure as F, SubmitInput, SubmitOutcome as O,
};
use crate::{
    app::AppState,
    shared::{auth, observability::RequestId},
};
use axum::{
    Extension, Json,
    extract::{Query, State, rejection::QueryRejection},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};
use uuid::Uuid;
fn respond(status: StatusCode, value: Value) -> Response {
    let mut r = (status, Json(value)).into_response();
    r.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    r
}
fn error(status: StatusCode, id: &RequestId, code: &str, message: &str) -> Response {
    respond(
        status,
        json!({"error":{"code":code,"message":message,"details":[]},"meta":{"requestId":id.0}}),
    )
}
pub async fn preview(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    query: Result<Query<application::PreviewQuery>, QueryRejection>,
) -> Response {
    let actor = match auth::authenticate(&state.pool, &headers).await {
        Ok(Some(actor)) => actor,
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
    let Ok(Query(query)) = query else {
        if state
            .attendance_repository
            .invalid(
                actor,
                Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4()),
                "attendance.preview",
            )
            .await
            .is_err()
        {
            return error(
                StatusCode::SERVICE_UNAVAILABLE,
                &id,
                "SERVICE_UNAVAILABLE",
                "Layanan belum siap.",
            );
        }
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_QUERY",
            "Parameter tidak valid.",
        );
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    match application::preview(&state.attendance_repository, actor, request, &query).await {
        Ok(value) => respond(
            StatusCode::OK,
            json!({"data":value,"meta":{"requestId":id.0}}),
        ),
        Err(F::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_QUERY",
            "Parameter tidak valid.",
        ),
        Err(F::Forbidden) => error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
        Err(F::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Jadwal tidak ditemukan atau tidak berlaku hari ini.",
        ),
        Err(F::Conflict) => error(
            StatusCode::CONFLICT,
            &id,
            "CONFLICT",
            "Data perlu direkonsiliasi.",
        ),
        Err(F::Unavailable) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}
pub async fn submit(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    body: Result<Json<SubmitInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let (actor, session, csrf) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => {
                return error(
                    StatusCode::FORBIDDEN,
                    &id,
                    "FORBIDDEN",
                    "Sesi atau perlindungan permintaan tidak valid.",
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
    let Ok(Json(input)) = body else {
        if state
            .attendance_repository
            .invalid(
                actor,
                Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4()),
                "attendance.submit",
            )
            .await
            .is_err()
        {
            return error(
                StatusCode::SERVICE_UNAVAILABLE,
                &id,
                "SERVICE_UNAVAILABLE",
                "Layanan belum siap.",
            );
        }
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    let context = Context {
        actor,
        session: &session,
        csrf: &csrf,
        request: Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4()),
    };
    match application::submit(&state.attendance_repository, context, &input).await {
        Ok(O::Created(session_id)) => respond(
            StatusCode::CREATED,
            json!({"data":{"id":session_id},"meta":{"requestId":id.0}}),
        ),
        Ok(O::Replayed(session_id)) => respond(
            StatusCode::OK,
            json!({"data":{"id":session_id},"meta":{"requestId":id.0}}),
        ),
        Err(F::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        ),
        Err(F::Forbidden) => error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
        Err(F::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Jadwal tidak ditemukan atau tidak berlaku hari ini.",
        ),
        Err(F::Conflict) => error(
            StatusCode::CONFLICT,
            &id,
            "CONFLICT",
            "Absensi sudah tersimpan atau data perlu dimuat ulang.",
        ),
        Err(F::Unavailable) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn correct(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<axum::extract::Path<Uuid>, axum::extract::rejection::PathRejection>,
    body: Result<Json<application::CorrectionInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let (actor, session, csrf) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => {
                return error(
                    StatusCode::FORBIDDEN,
                    &id,
                    "FORBIDDEN",
                    "Sesi atau perlindungan permintaan tidak valid.",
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
    let (Ok(axum::extract::Path(record)), Ok(Json(input))) = (path, body) else {
        if state
            .attendance_repository
            .invalid(
                actor,
                Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4()),
                "attendance.correct",
            )
            .await
            .is_err()
        {
            return error(
                StatusCode::SERVICE_UNAVAILABLE,
                &id,
                "SERVICE_UNAVAILABLE",
                "Layanan belum siap.",
            );
        }
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    let c = Context {
        actor,
        session: &session,
        csrf: &csrf,
        request: Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4()),
    };
    match application::correct(&state.attendance_repository, c, record, &input).await {
        Ok(()) => respond(
            StatusCode::OK,
            json!({"data":{"updated":true},"meta":{"requestId":id.0}}),
        ),
        Err(F::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        ),
        Err(F::Forbidden) => error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
        Err(F::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Data tidak ditemukan.",
        ),
        Err(F::Conflict) => error(
            StatusCode::CONFLICT,
            &id,
            "CONFLICT",
            "Absensi telah berubah; muat ulang.",
        ),
        Err(F::Unavailable) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

async fn invalid_query(state: &AppState, actor: Uuid, id: &RequestId, action: &str) -> Response {
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    if state
        .attendance_repository
        .invalid(actor, request, action)
        .await
        .is_err()
    {
        return error(
            StatusCode::SERVICE_UNAVAILABLE,
            id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        );
    }
    error(
        StatusCode::BAD_REQUEST,
        id,
        "INVALID_QUERY",
        "Parameter tidak valid.",
    )
}

pub async fn monitor(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    query: Result<Query<application::MonitorQuery>, QueryRejection>,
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
    let Ok(Query(query)) = query else {
        return invalid_query(&state, actor, &id, "attendance.monitor").await;
    };
    let Some(validated) = query.validate() else {
        return invalid_query(&state, actor, &id, "attendance.monitor").await;
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    match state
        .attendance_repository
        .monitor(actor, request, &validated)
        .await
    {
        Ok((rows, total, summary)) => respond(
            StatusCode::OK,
            json!({
                "data": rows,
                "meta": {
                    "requestId": id.0,
                    "pagination": {
                        "page": validated.page,
                        "limit": validated.limit,
                        "total": total,
                        "totalPages": total / validated.limit + i64::from(total % validated.limit != 0)
                    },
                    "summary": {
                        "open": summary.open,
                        "saved": summary.saved,
                        "needsReconciliation": summary.needs_reconciliation,
                        "total": summary.total
                    }
                }
            }),
        ),
        Err(F::Forbidden) => error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
        _ => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn correction_list(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    query: Result<Query<application::CorrectionListQuery>, QueryRejection>,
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
    let Ok(Query(query)) = query else {
        return invalid_query(&state, actor, &id, "attendance.correction_list").await;
    };
    let Some((page, limit, offset)) = query.validate() else {
        return invalid_query(&state, actor, &id, "attendance.correction_list").await;
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    match state
        .attendance_repository
        .correction_list(actor, request, &query, limit, offset)
        .await
    {
        Ok((rows, total)) => respond(
            StatusCode::OK,
            json!({"data":rows,"meta":{"requestId":id.0,"pagination":{"page":page,"limit":limit,"total":total,"totalPages":total/limit+i64::from(total%limit!=0)}}}),
        ),
        Err(F::Forbidden) => error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
        Err(F::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Data tidak ditemukan.",
        ),
        _ => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn teacher_list(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    query: Result<Query<application::TeacherAttendanceQuery>, QueryRejection>,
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
    let Ok(Query(query)) = query else {
        return invalid_query(&state, actor, &id, "attendance.teacher_list").await;
    };
    let Some((page, limit, offset)) = query.validate() else {
        return invalid_query(&state, actor, &id, "attendance.teacher_list").await;
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    match state
        .attendance_repository
        .teacher_list(actor, request, &query, limit, offset)
        .await
    {
        Ok((rows, total)) => respond(
            StatusCode::OK,
            json!({"data":rows,"meta":{"requestId":id.0,"pagination":{"page":page,"limit":limit,"total":total,"totalPages":total/limit+i64::from(total%limit!=0)}}}),
        ),
        Err(F::Forbidden) => error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
        _ => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn teacher_correct(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<axum::extract::Path<Uuid>, axum::extract::rejection::PathRejection>,
    body: Result<Json<application::CorrectionInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let (actor, session, csrf) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => {
                return error(
                    StatusCode::FORBIDDEN,
                    &id,
                    "FORBIDDEN",
                    "Sesi atau perlindungan permintaan tidak valid.",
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
    let (Ok(axum::extract::Path(record)), Ok(Json(input))) = (path, body) else {
        if state
            .attendance_repository
            .invalid(
                actor,
                Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4()),
                "attendance.teacher_correct",
            )
            .await
            .is_err()
        {
            return error(
                StatusCode::SERVICE_UNAVAILABLE,
                &id,
                "SERVICE_UNAVAILABLE",
                "Layanan belum siap.",
            );
        }
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    let c = Context {
        actor,
        session: &session,
        csrf: &csrf,
        request: Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4()),
    };
    match application::teacher_correct(&state.attendance_repository, c, record, &input).await {
        Ok(()) => respond(
            StatusCode::OK,
            json!({"data":{"updated":true},"meta":{"requestId":id.0}}),
        ),
        Err(F::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        ),
        Err(F::Forbidden) => error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
        Err(F::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Data tidak ditemukan.",
        ),
        Err(F::Conflict) => error(
            StatusCode::CONFLICT,
            &id,
            "CONFLICT",
            "Kehadiran pengajar telah berubah; muat ulang.",
        ),
        Err(F::Unavailable) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

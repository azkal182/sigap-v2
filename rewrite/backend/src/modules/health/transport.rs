use super::{
    application::{
        CorrectHealthVisitInput, CreateHealthVisitInput, ListHealthVisitsQuery,
        ReturnHealthVisitInput, StudentLookupQuery,
    },
    infrastructure::{self as db, WriteOutcome},
};
use crate::{
    app::AppState,
    shared::{auth, observability::RequestId},
};
use axum::{
    Extension, Json,
    extract::{
        Path, Query, State,
        rejection::{JsonRejection, PathRejection, QueryRejection},
    },
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};
use uuid::Uuid;

fn respond(status: StatusCode, body: Value) -> Response {
    let mut r = (status, Json(body)).into_response();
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

fn request(id: &RequestId) -> Uuid {
    Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4())
}

pub async fn list(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    query: Result<Query<ListHealthVisitsQuery>, QueryRejection>,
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
        let _ = db::audit(
            &state.pool,
            Some(actor),
            request(&id),
            "health.visit_list",
            "denied",
            None,
        )
        .await;
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_QUERY",
            "Parameter tidak valid.",
        );
    };
    match db::list(&state.pool, actor, request(&id), &q).await {
        Ok(Some((rows, total))) => respond(
            StatusCode::OK,
            json!({
                "data": rows,
                "meta": {
                    "requestId": id.0,
                    "pagination": {
                        "page": q.page,
                        "limit": q.limit,
                        "total": total,
                        "totalPages": total / q.limit + i64::from(total % q.limit != 0)
                    }
                }
            }),
        ),
        Ok(None) => {
            if db::audit(
                &state.pool,
                Some(actor),
                request(&id),
                "health.visit_list",
                "denied",
                None,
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
            error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.")
        }
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn lookup_students(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    query: Result<Query<StudentLookupQuery>, QueryRejection>,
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
        let _ = db::audit(
            &state.pool,
            Some(actor),
            request(&id),
            "health.student_lookup",
            "denied",
            None,
        )
        .await;
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_QUERY",
            "Parameter pencarian tidak valid.",
        );
    };
    match db::lookup_students(&state.pool, actor, request(&id), &q).await {
        Ok(Some(rows)) => respond(
            StatusCode::OK,
            json!({"data": rows, "meta": {"requestId": id.0}}),
        ),
        Ok(None) => {
            if db::audit(
                &state.pool,
                Some(actor),
                request(&id),
                "health.student_lookup",
                "denied",
                None,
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
            error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.")
        }
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn create(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    body: Result<Json<CreateHealthVisitInput>, JsonRejection>,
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
        let _ = db::audit(
            &state.pool,
            Some(actor),
            request(&id),
            "health.visit_create",
            "denied",
            None,
        )
        .await;
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    if !input.valid() {
        let _ = db::audit(
            &state.pool,
            Some(actor),
            request(&id),
            "health.visit_create",
            "denied",
            Some(input.student_id),
        )
        .await;
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Data kunjungan UKS tidak valid.",
        );
    }
    match db::create(&state.pool, actor, &session, &csrf, request(&id), &input).await {
        Ok(WriteOutcome::Ok(row)) => respond(
            StatusCode::CREATED,
            json!({"data": row, "meta": {"requestId": id.0}}),
        ),
        Ok(WriteOutcome::Forbidden) => {
            error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.")
        }
        Ok(WriteOutcome::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Santri aktif tidak ditemukan dalam cakupan Anda.",
        ),
        Ok(WriteOutcome::Conflict) => error(
            StatusCode::CONFLICT,
            &id,
            "CONFLICT",
            "Santri sudah tercatat sedang berada di UKS.",
        ),
        Ok(WriteOutcome::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Data kunjungan UKS tidak valid.",
        ),
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn record_return(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
    body: Result<Json<ReturnHealthVisitInput>, JsonRejection>,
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
    let (Ok(Path(visit_id)), Ok(Json(input))) = (path, body) else {
        let _ = db::audit(
            &state.pool,
            Some(actor),
            request(&id),
            "health.visit_return",
            "denied",
            None,
        )
        .await;
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    if !input.valid() {
        let _ = db::audit(
            &state.pool,
            Some(actor),
            request(&id),
            "health.visit_return",
            "denied",
            Some(visit_id),
        )
        .await;
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Waktu kembali ke kamar tidak valid.",
        );
    }
    match db::record_return(
        &state.pool,
        actor,
        &session,
        &csrf,
        request(&id),
        visit_id,
        &input,
    )
    .await
    {
        Ok(WriteOutcome::Ok(row)) => respond(
            StatusCode::OK,
            json!({"data": row, "meta": {"requestId": id.0}}),
        ),
        Ok(WriteOutcome::Forbidden) => {
            error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.")
        }
        Ok(WriteOutcome::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Catatan kunjungan UKS tidak ditemukan dalam cakupan Anda.",
        ),
        Ok(WriteOutcome::Conflict) => error(
            StatusCode::CONFLICT,
            &id,
            "CONFLICT",
            "Santri sudah tercatat kembali ke kamar atau revisi telah berubah.",
        ),
        Ok(WriteOutcome::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Waktu kembali tidak boleh lebih awal dari waktu masuk UKS.",
        ),
        Err(_) => error(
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
    path: Result<Path<Uuid>, PathRejection>,
    body: Result<Json<CorrectHealthVisitInput>, JsonRejection>,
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
    let (Ok(Path(visit_id)), Ok(Json(input))) = (path, body) else {
        let _ = db::audit(
            &state.pool,
            Some(actor),
            request(&id),
            "health.visit_correct",
            "denied",
            None,
        )
        .await;
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    if !input.valid() {
        let _ = db::audit(
            &state.pool,
            Some(actor),
            request(&id),
            "health.visit_correct",
            "denied",
            Some(visit_id),
        )
        .await;
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Data koreksi kunjungan UKS tidak valid.",
        );
    }
    match db::correct(
        &state.pool,
        actor,
        &session,
        &csrf,
        request(&id),
        visit_id,
        &input,
    )
    .await
    {
        Ok(WriteOutcome::Ok(row)) => respond(
            StatusCode::OK,
            json!({"data": row, "meta": {"requestId": id.0}}),
        ),
        Ok(WriteOutcome::Forbidden) => {
            error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.")
        }
        Ok(WriteOutcome::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Catatan kunjungan UKS tidak ditemukan dalam cakupan Anda.",
        ),
        Ok(WriteOutcome::Conflict) => error(
            StatusCode::CONFLICT,
            &id,
            "CONFLICT",
            "Catatan kunjungan UKS telah berubah; muat ulang.",
        ),
        Ok(WriteOutcome::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Rentang waktu koreksi tidak valid.",
        ),
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

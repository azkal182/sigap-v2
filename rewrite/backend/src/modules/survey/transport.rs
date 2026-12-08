use super::{
    application::{
        CreatePeriodInput, PublicLookupQuery, PublicSubmitInput, validate_create_period,
        validate_nis, validate_public_submit,
    },
    infrastructure::{self as db, Outcome},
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

fn respond_json(status: StatusCode, body: Value) -> Response {
    let mut r = (status, Json(body)).into_response();
    r.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    r
}

fn respond_csv(filename: &str, csv: String) -> Response {
    let mut r = (StatusCode::OK, csv).into_response();
    r.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("text/csv; charset=utf-8"),
    );
    r.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    if let Ok(disp) = HeaderValue::from_str(&format!("attachment; filename=\"{filename}\"")) {
        r.headers_mut().insert(header::CONTENT_DISPOSITION, disp);
    }
    r
}

fn error(status: StatusCode, id: &RequestId, code: &str, message: &str) -> Response {
    respond_json(
        status,
        json!({"error":{"code":code,"message":message,"details":[]},"meta":{"requestId":id.0}}),
    )
}

fn req_id(id: &RequestId) -> Uuid {
    Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4())
}

pub async fn list_periods(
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
                "Layanan sedang tidak tersedia.",
            );
        }
    };
    match db::list_periods(&state.pool, actor, req_id(&id)).await {
        Ok(Outcome::Ok(items)) => respond_json(
            StatusCode::OK,
            json!({"data": items, "meta": {"requestId": id.0}}),
        ),
        Ok(Outcome::Forbidden) => error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
        _ => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan sedang tidak tersedia.",
        ),
    }
}

pub async fn create_period(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    payload: Result<Json<CreatePeriodInput>, JsonRejection>,
) -> Response {
    let (actor, _, _) =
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
                    "Layanan sedang tidak tersedia.",
                );
            }
        };
    let Ok(Json(raw)) = payload else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "VALIDATION_ERROR",
            "Payload periode survei tidak valid.",
        );
    };
    let validated = match validate_create_period(raw) {
        Ok(v) => v,
        Err(msg) => return error(StatusCode::BAD_REQUEST, &id, "VALIDATION_ERROR", msg),
    };
    match db::create_period(&state.pool, actor, req_id(&id), &validated).await {
        Ok(Outcome::Ok(item)) => respond_json(
            StatusCode::CREATED,
            json!({"data": item, "meta": {"requestId": id.0}}),
        ),
        Ok(Outcome::Forbidden) => error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
        Ok(Outcome::BadRequest(msg)) => {
            error(StatusCode::BAD_REQUEST, &id, "VALIDATION_ERROR", msg)
        }
        Ok(Outcome::Conflict(msg)) => error(StatusCode::CONFLICT, &id, "CONFLICT", msg),
        _ => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan sedang tidak tersedia.",
        ),
    }
}

pub async fn activate_period(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
) -> Response {
    let (actor, _, _) =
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
                    "Layanan sedang tidak tersedia.",
                );
            }
        };
    let Ok(Path(period_id)) = path else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "VALIDATION_ERROR",
            "ID periode harus berupa UUID.",
        );
    };
    match db::activate_period(&state.pool, actor, req_id(&id), period_id).await {
        Ok(Outcome::Ok(item)) => respond_json(
            StatusCode::OK,
            json!({"data": item, "meta": {"requestId": id.0}}),
        ),
        Ok(Outcome::Forbidden) => error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
        Ok(Outcome::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Periode survei tidak ditemukan.",
        ),
        _ => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan sedang tidak tersedia.",
        ),
    }
}

pub async fn period_stats(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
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
                "Layanan sedang tidak tersedia.",
            );
        }
    };
    let Ok(Path(period_id)) = path else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "VALIDATION_ERROR",
            "ID periode harus berupa UUID.",
        );
    };
    match db::period_stats(&state.pool, actor, req_id(&id), period_id).await {
        Ok(Outcome::Ok(stats)) => respond_json(
            StatusCode::OK,
            json!({"data": stats, "meta": {"requestId": id.0}}),
        ),
        Ok(Outcome::Forbidden) => error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
        Ok(Outcome::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Periode survei tidak ditemukan.",
        ),
        _ => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan sedang tidak tersedia.",
        ),
    }
}

pub async fn export_comments_csv(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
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
                "Layanan sedang tidak tersedia.",
            );
        }
    };
    let Ok(Path(period_id)) = path else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "VALIDATION_ERROR",
            "ID periode harus berupa UUID.",
        );
    };
    match db::export_comments_csv(&state.pool, actor, req_id(&id), period_id).await {
        Ok(Outcome::Ok(csv)) => respond_csv("survey-comments.csv", csv),
        Ok(Outcome::Forbidden) => error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
        Ok(Outcome::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Periode survei tidak ditemukan.",
        ),
        _ => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan sedang tidak tersedia.",
        ),
    }
}

pub async fn public_active_period(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
) -> Response {
    match db::public_active_period(&state.pool).await {
        Ok(period) => respond_json(
            StatusCode::OK,
            json!({"data": period, "meta": {"requestId": id.0}}),
        ),
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan sedang tidak tersedia.",
        ),
    }
}

pub async fn public_lookup_student(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    query: Result<Query<PublicLookupQuery>, QueryRejection>,
) -> Response {
    let Ok(Query(raw)) = query else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "VALIDATION_ERROR",
            "Parameter nis wajib diisi.",
        );
    };
    let nis = match validate_nis(&raw.nis) {
        Ok(v) => v,
        Err(msg) => return error(StatusCode::BAD_REQUEST, &id, "VALIDATION_ERROR", msg),
    };
    match db::public_lookup_student(&state.pool, &nis).await {
        Ok(Outcome::Ok(student)) => respond_json(
            StatusCode::OK,
            json!({"data": student, "meta": {"requestId": id.0}}),
        ),
        Ok(Outcome::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Santri tidak ditemukan atau belum ada periode survei aktif.",
        ),
        _ => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan sedang tidak tersedia.",
        ),
    }
}

pub async fn public_submit_response(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    path: Result<Path<Uuid>, PathRejection>,
    payload: Result<Json<PublicSubmitInput>, JsonRejection>,
) -> Response {
    let Ok(Path(period_id)) = path else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "VALIDATION_ERROR",
            "ID periode harus berupa UUID.",
        );
    };
    let Ok(Json(raw)) = payload else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "VALIDATION_ERROR",
            "Payload jawaban survei tidak valid.",
        );
    };
    let validated = match validate_public_submit(raw) {
        Ok(v) => v,
        Err(msg) => return error(StatusCode::BAD_REQUEST, &id, "VALIDATION_ERROR", msg),
    };
    match db::public_submit_response(&state.pool, req_id(&id), period_id, &validated).await {
        Ok(Outcome::Ok(item)) => respond_json(
            StatusCode::CREATED,
            json!({"data": item, "meta": {"requestId": id.0}}),
        ),
        Ok(Outcome::BadRequest(msg)) => {
            error(StatusCode::BAD_REQUEST, &id, "VALIDATION_ERROR", msg)
        }
        Ok(Outcome::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Periode survei atau santri tidak ditemukan.",
        ),
        Ok(Outcome::Conflict(msg)) => error(StatusCode::CONFLICT, &id, "CONFLICT", msg),
        _ => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan sedang tidak tersedia.",
        ),
    }
}

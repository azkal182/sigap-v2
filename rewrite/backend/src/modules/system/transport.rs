use axum::{
    Json,
    extract::State,
    http::{HeaderValue, StatusCode},
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};
use subtle::ConstantTimeEq;

use crate::{app::AppState, shared::observability::RequestId};

pub(crate) async fn metrics(
    State(state): State<AppState>,
    axum::Extension(id): axum::Extension<RequestId>,
    headers: axum::http::HeaderMap,
) -> Response {
    let Some(expected) = &state.metrics_token else {
        return error(
            StatusCode::NOT_FOUND,
            &id.0,
            "NOT_FOUND",
            "Halaman tidak ditemukan.",
        );
    };
    let supplied = headers
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|h| h.to_str().ok())
        .and_then(|h| h.strip_prefix("Bearer "))
        .unwrap_or("");
    if !bool::from(expected.as_bytes().ct_eq(supplied.as_bytes())) {
        let mut response = error(
            StatusCode::UNAUTHORIZED,
            &id.0,
            "UNAUTHENTICATED",
            "Autentikasi diperlukan.",
        );
        response.headers_mut().insert(
            axum::http::header::WWW_AUTHENTICATE,
            HeaderValue::from_static("Bearer"),
        );
        return response;
    }
    match state.metrics.render() {
        Some(body) => (
            [
                (
                    axum::http::header::CONTENT_TYPE,
                    "text/plain; version=0.0.4; charset=utf-8",
                ),
                (axum::http::header::CACHE_CONTROL, "no-store"),
            ],
            body,
        )
            .into_response(),
        None => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id.0,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

fn response(status: StatusCode, request_id: &str, data: Value) -> Response {
    (
        status,
        Json(json!({"data": data, "meta": {"requestId": request_id}})),
    )
        .into_response()
}

fn error(status: StatusCode, request_id: &str, code: &str, message: &str) -> Response {
    (status, Json(json!({"error": {"code":code,"message":message,"details":[]},"meta":{"requestId":request_id}}))).into_response()
}

pub(crate) async fn live(axum::Extension(id): axum::Extension<RequestId>) -> Response {
    response(StatusCode::OK, &id.0, json!({"status":"ok"}))
}

pub(crate) async fn ready(
    State(state): State<AppState>,
    axum::Extension(id): axum::Extension<RequestId>,
) -> Response {
    match sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(&state.pool)
        .await
    {
        Ok(1) => response(StatusCode::OK, &id.0, json!({"status":"ready"})),
        _ => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id.0,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub(crate) async fn not_found(axum::Extension(id): axum::Extension<RequestId>) -> Response {
    error(
        StatusCode::NOT_FOUND,
        &id.0,
        "NOT_FOUND",
        "Halaman tidak ditemukan.",
    )
}

pub(crate) async fn method_not_allowed(
    axum::Extension(id): axum::Extension<RequestId>,
    uri: axum::http::Uri,
) -> Response {
    let mut result = error(
        StatusCode::METHOD_NOT_ALLOWED,
        &id.0,
        "METHOD_NOT_ALLOWED",
        "Metode tidak didukung.",
    );
    result.headers_mut().insert(
        axum::http::header::ALLOW,
        HeaderValue::from_static(match uri.path() {
            "/api/v1/auth/login" | "/api/v1/auth/logout" | "/api/v1/auth/change-password" => "POST",
            _ => "GET, HEAD",
        }),
    );
    result
}

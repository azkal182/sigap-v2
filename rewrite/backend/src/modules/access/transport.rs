use super::application::{self, Failure};
use crate::{
    app::AppState,
    shared::{auth, observability::RequestId},
};
use axum::{
    Extension, Json,
    extract::State,
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde_json::json;
use uuid::Uuid;
pub async fn me(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
) -> Response {
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let actor = match auth::authenticate(&state.pool, &headers).await {
        Ok(v) => v,
        Err(_) => return error(&id, StatusCode::SERVICE_UNAVAILABLE, "SERVICE_UNAVAILABLE"),
    };
    match application::get_own(&state.own_access_repository, actor, request).await {
        Ok(data) => make(
            StatusCode::OK,
            json!({"data":data,"meta":{"requestId":id.0}}),
        ),
        Err(Failure::Unauthenticated) => error(&id, StatusCode::UNAUTHORIZED, "UNAUTHENTICATED"),
        Err(Failure::Unavailable) => {
            error(&id, StatusCode::SERVICE_UNAVAILABLE, "SERVICE_UNAVAILABLE")
        }
    }
}
fn error(id: &RequestId, status: StatusCode, code: &str) -> Response {
    make(
        status,
        json!({"error":{"code":code,"message":"Permintaan tidak tersedia.","details":[]},"meta":{"requestId":id.0}}),
    )
}
fn make(status: StatusCode, body: serde_json::Value) -> Response {
    let mut result = (status, Json(body)).into_response();
    result
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    result
}

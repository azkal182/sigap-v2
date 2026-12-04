use super::application::{self, Failure, ListQuery};
use crate::{
    app::AppState,
    shared::{auth, observability::RequestId},
};
use axum::{
    Extension, Json,
    extract::{Path, Query, State, rejection::QueryRejection},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};
use uuid::Uuid;
fn respond(status: StatusCode, body: Value) -> Response {
    let mut response = (status, Json(body)).into_response();
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}
fn error(status: StatusCode, id: &RequestId, code: &str, message: &str) -> Response {
    respond(
        status,
        json!({"error":{"code":code,"message":message,"details":[]},"meta":{"requestId":id.0}}),
    )
}

async fn invalid_write(
    state: &AppState,
    id: &RequestId,
    actor: Uuid,
    action: &str,
    message: &str,
) -> Response {
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    if application::audit_denied(&state.teaching_repository, actor, request, action)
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
    error(StatusCode::BAD_REQUEST, id, "INVALID_REQUEST", message)
}

mod homerooms;
mod schedules;
mod teachers;

pub(crate) use homerooms::{assign_homeroom, close_homeroom, get_homeroom};
pub(crate) use schedules::{
    close_schedule, close_slot, create_schedule, create_slot, list_schedules, list_slots,
    schedule_reconciliation, update_slot,
};
pub(crate) use teachers::{
    assign_substitute, create_teacher, get_substitute, get_teacher, list_teachers,
    set_teacher_dormitories, set_teacher_status, update_teacher,
};

use super::{
    application::{
        AssignmentQuery, CreateAssignmentInput, GroupInput, TermInput, validate_assignment_query,
        validate_create_assignment, validate_group, validate_term,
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

fn error(status: StatusCode, id: &RequestId, code: &str, message: &str) -> Response {
    respond_json(
        status,
        json!({"error":{"code":code,"message":message,"details":[]},"meta":{"requestId":id.0}}),
    )
}

fn req_id(id: &RequestId) -> Uuid {
    Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4())
}

fn bad_request(id: &RequestId, msg: &str) -> Response {
    error(StatusCode::BAD_REQUEST, id, "VALIDATION_ERROR", msg)
}

fn unauthenticated(id: &RequestId) -> Response {
    error(
        StatusCode::UNAUTHORIZED,
        id,
        "UNAUTHENTICATED",
        "Sesi tidak valid.",
    )
}

fn forbidden(id: &RequestId) -> Response {
    error(StatusCode::FORBIDDEN, id, "FORBIDDEN", "Akses ditolak.")
}

fn not_found(id: &RequestId) -> Response {
    error(
        StatusCode::NOT_FOUND,
        id,
        "NOT_FOUND",
        "Data tidak ditemukan.",
    )
}

fn conflict(id: &RequestId, msg: &str) -> Response {
    error(StatusCode::CONFLICT, id, "CONFLICT", msg)
}

fn unavailable(id: &RequestId) -> Response {
    error(
        StatusCode::SERVICE_UNAVAILABLE,
        id,
        "SERVICE_UNAVAILABLE",
        "Layanan sedang tidak tersedia.",
    )
}

pub async fn list_groups(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
) -> Response {
    let actor = match auth::authenticate(&state.pool, &headers).await {
        Ok(Some(v)) => v,
        Ok(None) => return unauthenticated(&id),
        Err(_) => return unavailable(&id),
    };
    match db::list_groups(&state.pool, actor, req_id(&id)).await {
        Ok(Outcome::Ok(items)) => respond_json(
            StatusCode::OK,
            json!({"data": items, "meta": {"requestId": id.0}}),
        ),
        Ok(Outcome::Forbidden) => forbidden(&id),
        Ok(_) => not_found(&id),
        Err(_) => unavailable(&id),
    }
}

pub async fn create_group(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    payload: Result<Json<GroupInput>, JsonRejection>,
) -> Response {
    let (actor, _, _) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => return forbidden(&id),
            Err(_) => return unavailable(&id),
        };
    let Ok(Json(raw)) = payload else {
        return bad_request(&id, "Payload kepengurusan tidak valid.");
    };
    let validated = match validate_group(raw) {
        Ok(v) => v,
        Err(msg) => return bad_request(&id, msg),
    };
    match db::create_group(&state.pool, actor, req_id(&id), &validated).await {
        Ok(Outcome::Ok(item)) => respond_json(
            StatusCode::CREATED,
            json!({"data": item, "meta": {"requestId": id.0}}),
        ),
        Ok(Outcome::Forbidden) => forbidden(&id),
        Ok(Outcome::Conflict(msg)) => conflict(&id, msg),
        Ok(Outcome::NotFound) => not_found(&id),
        Err(_) => unavailable(&id),
    }
}

pub async fn update_group(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
    payload: Result<Json<GroupInput>, JsonRejection>,
) -> Response {
    let (actor, _, _) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => return forbidden(&id),
            Err(_) => return unavailable(&id),
        };
    let Ok(Path(group_id)) = path else {
        return bad_request(&id, "ID kepengurusan harus berupa UUID.");
    };
    let Ok(Json(raw)) = payload else {
        return bad_request(&id, "Payload kepengurusan tidak valid.");
    };
    let validated = match validate_group(raw) {
        Ok(v) => v,
        Err(msg) => return bad_request(&id, msg),
    };
    match db::update_group(&state.pool, actor, req_id(&id), group_id, &validated).await {
        Ok(Outcome::Ok(item)) => respond_json(
            StatusCode::OK,
            json!({"data": item, "meta": {"requestId": id.0}}),
        ),
        Ok(Outcome::Forbidden) => forbidden(&id),
        Ok(Outcome::Conflict(msg)) => conflict(&id, msg),
        Ok(Outcome::NotFound) => not_found(&id),
        Err(_) => unavailable(&id),
    }
}

pub async fn list_terms(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
) -> Response {
    let actor = match auth::authenticate(&state.pool, &headers).await {
        Ok(Some(v)) => v,
        Ok(None) => return unauthenticated(&id),
        Err(_) => return unavailable(&id),
    };
    match db::list_terms(&state.pool, actor, req_id(&id)).await {
        Ok(Outcome::Ok(items)) => respond_json(
            StatusCode::OK,
            json!({"data": items, "meta": {"requestId": id.0}}),
        ),
        Ok(Outcome::Forbidden) => forbidden(&id),
        Ok(_) => not_found(&id),
        Err(_) => unavailable(&id),
    }
}

pub async fn create_term(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    payload: Result<Json<TermInput>, JsonRejection>,
) -> Response {
    let (actor, _, _) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => return forbidden(&id),
            Err(_) => return unavailable(&id),
        };
    let Ok(Json(raw)) = payload else {
        return bad_request(&id, "Payload periode kepengurusan tidak valid.");
    };
    let validated = match validate_term(raw) {
        Ok(v) => v,
        Err(msg) => return bad_request(&id, msg),
    };
    match db::create_term(&state.pool, actor, req_id(&id), &validated).await {
        Ok(Outcome::Ok(item)) => respond_json(
            StatusCode::CREATED,
            json!({"data": item, "meta": {"requestId": id.0}}),
        ),
        Ok(Outcome::Forbidden) => forbidden(&id),
        Ok(Outcome::Conflict(msg)) => conflict(&id, msg),
        Ok(Outcome::NotFound) => not_found(&id),
        Err(_) => unavailable(&id),
    }
}

pub async fn update_term(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
    payload: Result<Json<TermInput>, JsonRejection>,
) -> Response {
    let (actor, _, _) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => return forbidden(&id),
            Err(_) => return unavailable(&id),
        };
    let Ok(Path(term_id)) = path else {
        return bad_request(&id, "ID periode harus berupa UUID.");
    };
    let Ok(Json(raw)) = payload else {
        return bad_request(&id, "Payload periode kepengurusan tidak valid.");
    };
    let validated = match validate_term(raw) {
        Ok(v) => v,
        Err(msg) => return bad_request(&id, msg),
    };
    match db::update_term(&state.pool, actor, req_id(&id), term_id, &validated).await {
        Ok(Outcome::Ok(item)) => respond_json(
            StatusCode::OK,
            json!({"data": item, "meta": {"requestId": id.0}}),
        ),
        Ok(Outcome::Forbidden) => forbidden(&id),
        Ok(Outcome::Conflict(msg)) => conflict(&id, msg),
        Ok(Outcome::NotFound) => not_found(&id),
        Err(_) => unavailable(&id),
    }
}

pub async fn list_assignments(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    query: Result<Query<AssignmentQuery>, QueryRejection>,
) -> Response {
    let actor = match auth::authenticate(&state.pool, &headers).await {
        Ok(Some(v)) => v,
        Ok(None) => return unauthenticated(&id),
        Err(_) => return unavailable(&id),
    };
    let Ok(Query(raw)) = query else {
        return bad_request(&id, "Parameter filter penugasan tidak valid.");
    };
    let validated = match validate_assignment_query(raw) {
        Ok(v) => v,
        Err(msg) => return bad_request(&id, msg),
    };
    match db::list_assignments(&state.pool, actor, req_id(&id), &validated).await {
        Ok(Outcome::Ok((items, total))) => {
            let total_pages = if total == 0 {
                0
            } else {
                (total + validated.limit - 1) / validated.limit
            };
            respond_json(
                StatusCode::OK,
                json!({
                    "data": items,
                    "meta": {
                        "requestId": id.0,
                        "pagination": {
                            "page": validated.page,
                            "limit": validated.limit,
                            "total": total,
                            "totalPages": total_pages
                        }
                    }
                }),
            )
        }
        Ok(Outcome::Forbidden) => forbidden(&id),
        Ok(_) => not_found(&id),
        Err(_) => unavailable(&id),
    }
}

pub async fn create_assignment(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    payload: Result<Json<CreateAssignmentInput>, JsonRejection>,
) -> Response {
    let (actor, _, _) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => return forbidden(&id),
            Err(_) => return unavailable(&id),
        };
    let Ok(Json(raw)) = payload else {
        return bad_request(&id, "Payload penugasan pengurus tidak valid.");
    };
    let validated = match validate_create_assignment(raw) {
        Ok(v) => v,
        Err(msg) => return bad_request(&id, msg),
    };
    match db::create_assignment(&state.pool, actor, req_id(&id), &validated).await {
        Ok(Outcome::Ok(item)) => respond_json(
            StatusCode::CREATED,
            json!({"data": item, "meta": {"requestId": id.0}}),
        ),
        Ok(Outcome::Forbidden) => forbidden(&id),
        Ok(Outcome::Conflict(msg)) => conflict(&id, msg),
        Ok(Outcome::NotFound) => not_found(&id),
        Err(_) => unavailable(&id),
    }
}

pub async fn delete_assignment(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
) -> Response {
    let (actor, _, _) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => return forbidden(&id),
            Err(_) => return unavailable(&id),
        };
    let Ok(Path(assignment_id)) = path else {
        return bad_request(&id, "ID penugasan harus berupa UUID.");
    };
    match db::delete_assignment(&state.pool, actor, req_id(&id), assignment_id).await {
        Ok(Outcome::Ok(item)) => respond_json(
            StatusCode::OK,
            json!({"data": item, "meta": {"requestId": id.0}}),
        ),
        Ok(Outcome::Forbidden) => forbidden(&id),
        Ok(Outcome::NotFound) => not_found(&id),
        Ok(Outcome::Conflict(msg)) => conflict(&id, msg),
        Err(_) => unavailable(&id),
    }
}

pub async fn student_leadership_history(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
) -> Response {
    let actor = match auth::authenticate(&state.pool, &headers).await {
        Ok(Some(v)) => v,
        Ok(None) => return unauthenticated(&id),
        Err(_) => return unavailable(&id),
    };
    let Ok(Path(student_id)) = path else {
        return bad_request(&id, "ID santri harus berupa UUID.");
    };
    match db::student_leadership_history(&state.pool, actor, req_id(&id), student_id).await {
        Ok(Outcome::Ok(items)) => respond_json(
            StatusCode::OK,
            json!({"data": items, "meta": {"requestId": id.0}}),
        ),
        Ok(Outcome::Forbidden) => forbidden(&id),
        Ok(Outcome::NotFound) => not_found(&id),
        Ok(Outcome::Conflict(msg)) => conflict(&id, msg),
        Err(_) => unavailable(&id),
    }
}

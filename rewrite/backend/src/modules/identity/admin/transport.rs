use super::application::{self, Failure, ListInput, ResetInput, UpdateInput};
use crate::{app::AppState, shared::observability::RequestId};
use axum::{
    Extension, Json,
    extract::{
        Path, Query, State,
        rejection::{JsonRejection, PathRejection, QueryRejection},
    },
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde::Deserialize;
use serde_json::{Value, json};
use uuid::Uuid;
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ResetPassword {
    new_password: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UserListQuery {
    page: Option<i64>,
    limit: Option<i64>,
    search: Option<String>,
}
fn request_id(id: &RequestId) -> Uuid {
    Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4())
}
fn response(status: StatusCode, body: Value) -> Response {
    let mut response = (status, Json(body)).into_response();
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}
fn fail(id: &RequestId, failure: Failure) -> Response {
    let (status, code, message) = match failure {
        Failure::Unauthenticated => (
            StatusCode::UNAUTHORIZED,
            "UNAUTHENTICATED",
            "Permintaan ditolak.",
        ),
        Failure::Forbidden => (StatusCode::FORBIDDEN, "FORBIDDEN", "Permintaan ditolak."),
        Failure::Conflict => (
            StatusCode::CONFLICT,
            "CONFLICT",
            "Data bertabrakan dengan data yang ada.",
        ),
        Failure::NotFound => (StatusCode::NOT_FOUND, "NOT_FOUND", "Data tidak ditemukan."),
        Failure::InvalidRequest => (
            StatusCode::BAD_REQUEST,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        ),
        Failure::InvalidQuery => (
            StatusCode::BAD_REQUEST,
            "INVALID_QUERY",
            "Parameter tidak valid.",
        ),
        Failure::InvalidPassword => (
            StatusCode::UNPROCESSABLE_ENTITY,
            "VALIDATION_FAILED",
            "Password harus terdiri dari 8 sampai 72 byte.",
        ),
        Failure::RateLimited => (
            StatusCode::TOO_MANY_REQUESTS,
            "RATE_LIMITED",
            "Permintaan ditolak.",
        ),
        Failure::Unavailable => (
            StatusCode::SERVICE_UNAVAILABLE,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    };
    response(
        status,
        json!({"error":{"code":code,"message":message,"details":[]},"meta":{"requestId":id.0}}),
    )
}
fn invalid(id: &RequestId) -> Response {
    response(
        StatusCode::BAD_REQUEST,
        json!({"error":{"code":"INVALID_REQUEST","message":"Permintaan tidak valid.","details":[]},"meta":{"requestId":id.0}}),
    )
}
fn token(headers: &HeaderMap) -> Option<&str> {
    let mut cookies = headers.get_all(header::COOKIE).iter();
    let cookie = cookies.next()?.to_str().ok()?;
    if cookies.next().is_some() {
        return None;
    }
    let mut values = cookie
        .split(';')
        .filter_map(|v| v.trim().strip_prefix("sigap_session="));
    let value = values.next()?;
    if values.next().is_some() {
        return None;
    }
    Some(value)
}
pub async fn reset_password(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
    body: Result<Json<ResetPassword>, JsonRejection>,
) -> Response {
    let Ok(Path(target)) = path else {
        return invalid(&id);
    };
    let Ok(Json(input)) = body else {
        return invalid(&id);
    };
    let origin = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok());
    let csrf = headers
        .get("x-csrf-token")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let request = ResetInput {
        token: token(&headers),
        csrf,
        origin_valid: state
            .web_origin
            .as_deref()
            .is_some_and(|v| Some(v) == origin),
        target,
        password: input.new_password,
        request: request_id(&id),
    };
    match application::reset_password(&state.admin_repository, request).await {
        Ok(()) => response(
            StatusCode::OK,
            json!({"data":{"changed":true},"meta":{"requestId":id.0}}),
        ),
        Err(e) => fail(&id, e),
    }
}
pub async fn list_users(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    query: Result<Query<UserListQuery>, QueryRejection>,
) -> Response {
    let Ok(Query(input)) = query else {
        return fail(&id, Failure::InvalidQuery);
    };
    let page = input.page.unwrap_or(1);
    let limit = input.limit.unwrap_or(25);
    let search = input.search.unwrap_or_default();
    let request = ListInput {
        token: token(&headers),
        page,
        limit,
        search: &search,
        request: request_id(&id),
    };
    match application::list_users(&state.admin_repository, request).await {
        Ok((total, users)) => response(
            StatusCode::OK,
            json!({"data":users,"meta":{"requestId":id.0,"pagination":{"page":page,"limit":limit,"total":total,"totalPages":total/limit+i64::from(total%limit!=0)}}}),
        ),
        Err(e) => fail(&id, e),
    }
}

fn present_non_null<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Deserialize<'de>,
{
    T::deserialize(deserializer).map(Some)
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UpdateUser {
    #[serde(default, deserialize_with = "present_non_null")]
    name: Option<String>,
    #[serde(default, deserialize_with = "present_non_null")]
    username: Option<String>,
    #[serde(default, deserialize_with = "present_non_null")]
    enabled: Option<bool>,
}
pub async fn update_user(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
    body: Result<Json<UpdateUser>, JsonRejection>,
) -> Response {
    let Ok(Path(target)) = path else {
        return invalid(&id);
    };
    let Ok(Json(input)) = body else {
        return invalid(&id);
    };
    let origin = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok());
    let csrf = headers
        .get("x-csrf-token")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let request = UpdateInput {
        token: token(&headers),
        csrf,
        origin_valid: state
            .web_origin
            .as_deref()
            .is_some_and(|v| Some(v) == origin),
        target,
        name: input.name,
        username: input.username,
        enabled: input.enabled,
        request: request_id(&id),
    };
    match application::update_user(&state.admin_repository, request).await {
        Ok(()) => response(
            StatusCode::OK,
            json!({"data":{"updated":true},"meta":{"requestId":id.0}}),
        ),
        Err(e) => fail(&id, e),
    }
}

pub async fn user_detail(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
) -> Response {
    let Ok(Path(target)) = path else {
        return invalid(&id);
    };
    match application::user_detail(
        &state.admin_repository,
        token(&headers),
        target,
        request_id(&id),
    )
    .await
    {
        Ok(data) => response(
            StatusCode::OK,
            json!({"data":data,"meta":{"requestId":id.0}}),
        ),
        Err(e) => fail(&id, e),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OverrideInput {
    permission_id: Uuid,
    allow: bool,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateUser {
    username: String,
    name: String,
    password: String,
    role_id: Uuid,
    #[serde(default)]
    groups: Vec<String>,
    #[serde(default)]
    dormitory_ids: Vec<Uuid>,
    #[serde(default)]
    permission_overrides: Vec<OverrideInput>,
    #[serde(default)]
    all_dormitories: bool,
    #[serde(default)]
    enabled: bool,
}
pub async fn create_user(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    body: Result<Json<CreateUser>, JsonRejection>,
) -> Response {
    let Ok(Json(input)) = body else {
        return invalid(&id);
    };
    let origin = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok());
    let csrf = headers
        .get("x-csrf-token")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let request = application::CreateInput {
        token: token(&headers),
        csrf,
        origin_valid: state
            .web_origin
            .as_deref()
            .is_some_and(|v| Some(v) == origin),
        username: input.username,
        name: input.name,
        password: input.password,
        role_id: input.role_id,
        groups: input.groups,
        dormitories: input.dormitory_ids,
        all_dormitories: input.all_dormitories,
        overrides: input
            .permission_overrides
            .into_iter()
            .map(|o| application::PermissionOverride {
                permission_id: o.permission_id,
                allow: o.allow,
            })
            .collect(),
        enabled: input.enabled,
        request: request_id(&id),
    };
    match application::create_user(&state.admin_repository, request).await {
        Ok(user_id) => {
            let mut result = response(
                StatusCode::CREATED,
                json!({"data":{"id":user_id},"meta":{"requestId":id.0}}),
            );
            if let Ok(location) = HeaderValue::from_str(&format!("/api/v1/users/{user_id}")) {
                result.headers_mut().insert(header::LOCATION, location);
            }
            result
        }
        Err(e) => fail(&id, e),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SetAccess {
    role_id: Uuid,
    groups: Vec<String>,
    dormitory_ids: Vec<Uuid>,
    permission_overrides: Vec<OverrideInput>,
    #[serde(default, deserialize_with = "present_non_null")]
    all_dormitories: Option<bool>,
}
pub async fn set_access(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
    body: Result<Json<SetAccess>, JsonRejection>,
) -> Response {
    let Ok(Path(target)) = path else {
        return invalid(&id);
    };
    let Ok(Json(input)) = body else {
        return invalid(&id);
    };
    let origin = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok());
    let csrf = headers
        .get("x-csrf-token")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let request = application::SetAccessInput {
        token: token(&headers),
        csrf,
        origin_valid: state
            .web_origin
            .as_deref()
            .is_some_and(|v| Some(v) == origin),
        target,
        role_id: input.role_id,
        groups: input.groups,
        dormitories: input.dormitory_ids,
        all_dormitories: input.all_dormitories,
        overrides: input
            .permission_overrides
            .into_iter()
            .map(|o| application::PermissionOverride {
                permission_id: o.permission_id,
                allow: o.allow,
            })
            .collect(),
        request: request_id(&id),
    };
    match application::set_access(&state.admin_repository, request).await {
        Ok(()) => response(
            StatusCode::OK,
            json!({"data":{"updated":true},"meta":{"requestId":id.0}}),
        ),
        Err(e) => fail(&id, e),
    }
}

pub async fn catalog(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<String>, PathRejection>,
) -> Response {
    let Ok(Path(kind)) = path else {
        return invalid(&id);
    };
    match application::catalog(
        &state.admin_repository,
        token(&headers),
        &kind,
        request_id(&id),
    )
    .await
    {
        Ok(data) => response(
            StatusCode::OK,
            json!({"data":data,"meta":{"requestId":id.0}}),
        ),
        Err(e) => fail(&id, e),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SaveRole {
    name: String,
    permission_ids: Vec<Uuid>,
    #[serde(default)]
    dormitory_ids: Vec<Uuid>,
}
async fn role_mutation(
    state: AppState,
    id: RequestId,
    headers: HeaderMap,
    role_id: Option<Uuid>,
    body: Result<Json<SaveRole>, JsonRejection>,
) -> Response {
    let Ok(Json(input)) = body else {
        return invalid(&id);
    };
    let origin = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok());
    let csrf = headers
        .get("x-csrf-token")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    let request = application::RoleInput {
        token: token(&headers),
        csrf,
        origin_valid: state
            .web_origin
            .as_deref()
            .is_some_and(|v| Some(v) == origin),
        role_id,
        name: input.name,
        permissions: input.permission_ids,
        dormitories: input.dormitory_ids,
        request: request_id(&id),
    };
    match application::save_role(&state.admin_repository, request).await {
        Ok(role) => {
            let status = if role_id.is_none() {
                StatusCode::CREATED
            } else {
                StatusCode::OK
            };
            let mut result = response(
                status,
                json!({"data":{"id":role},"meta":{"requestId":id.0}}),
            );
            if role_id.is_none()
                && let Ok(location) = HeaderValue::from_str(&format!("/api/v1/roles/{role}"))
            {
                result.headers_mut().insert(header::LOCATION, location);
            }
            result
        }
        Err(e) => fail(&id, e),
    }
}
pub async fn create_role(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    body: Result<Json<SaveRole>, JsonRejection>,
) -> Response {
    role_mutation(state, id, headers, None, body).await
}
pub async fn update_role(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
    body: Result<Json<SaveRole>, JsonRejection>,
) -> Response {
    let Ok(Path(role)) = path else {
        return invalid(&id);
    };
    role_mutation(state, id, headers, Some(role), body).await
}

pub async fn delete_role(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
) -> Response {
    let Ok(Path(role)) = path else {
        return invalid(&id);
    };
    let origin = headers.get(header::ORIGIN).and_then(|v| v.to_str().ok());
    let csrf = headers
        .get("x-csrf-token")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    match application::delete_role(
        &state.admin_repository,
        token(&headers),
        csrf,
        state
            .web_origin
            .as_deref()
            .is_some_and(|v| Some(v) == origin),
        role,
        request_id(&id),
    )
    .await
    {
        Ok(()) => response(
            StatusCode::OK,
            json!({"data":{"deleted":true},"meta":{"requestId":id.0}}),
        ),
        Err(e) => fail(&id, e),
    }
}

pub async fn role_detail(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
) -> Response {
    let Ok(Path(role)) = path else {
        return invalid(&id);
    };
    match application::role_detail(
        &state.admin_repository,
        token(&headers),
        role,
        request_id(&id),
    )
    .await
    {
        Ok(data) => response(
            StatusCode::OK,
            json!({"data":data,"meta":{"requestId":id.0}}),
        ),
        Err(e) => fail(&id, e),
    }
}

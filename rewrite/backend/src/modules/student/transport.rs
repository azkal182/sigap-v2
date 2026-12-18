use super::application::{HistoryQuery, ListQuery};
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

fn result(status: StatusCode, body: Value) -> Response {
    let mut response = (status, Json(body)).into_response();
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}
fn error(status: StatusCode, id: &RequestId, code: &str, message: &str) -> Response {
    result(
        status,
        json!({"error":{"code":code,"message":message,"details":[]},"meta":{"requestId":id.0}}),
    )
}
fn unavailable(id: &RequestId) -> Response {
    error(
        StatusCode::SERVICE_UNAVAILABLE,
        id,
        "SERVICE_UNAVAILABLE",
        "Layanan belum siap.",
    )
}
fn invalid(id: &RequestId) -> Response {
    error(
        StatusCode::BAD_REQUEST,
        id,
        "INVALID_REQUEST",
        "Permintaan tidak valid.",
    )
}

fn identity_error(e: super::application::IdentityFailure, id: &RequestId) -> Response {
    match e {
        super::application::IdentityFailure::Invalid => invalid(id),
        super::application::IdentityFailure::NotFound => error(
            StatusCode::NOT_FOUND,
            id,
            "NOT_FOUND",
            "Data tidak ditemukan.",
        ),
        super::application::IdentityFailure::Conflict => error(
            StatusCode::CONFLICT,
            id,
            "CONFLICT",
            "Identitas anggota memerlukan rekonsiliasi.",
        ),
        super::application::IdentityFailure::Forbidden => {
            error(StatusCode::FORBIDDEN, id, "FORBIDDEN", "Akses ditolak.")
        }
        super::application::IdentityFailure::Unavailable => unavailable(id),
    }
}

fn write_response(value: Result<(), super::application::WriteFailure>, id: &RequestId) -> Response {
    match value {
        Ok(()) => result(
            StatusCode::OK,
            json!({"data":{"updated":true},"meta":{"requestId":id.0}}),
        ),
        Err(super::application::WriteFailure::Invalid) => invalid(id),
        Err(super::application::WriteFailure::NotFound) => error(
            StatusCode::NOT_FOUND,
            id,
            "NOT_FOUND",
            "Data tidak ditemukan.",
        ),
        Err(super::application::WriteFailure::Conflict) => error(
            StatusCode::CONFLICT,
            id,
            "CONFLICT",
            "Status atau riwayat memerlukan rekonsiliasi.",
        ),
        Err(super::application::WriteFailure::Unavailable) => unavailable(id),
    }
}

fn request_uuid(id: &RequestId) -> Uuid {
    Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4())
}
async fn authorize(
    state: &AppState,
    headers: &HeaderMap,
    id: &RequestId,
    action: &str,
) -> Result<Uuid, Box<Response>> {
    let user = match auth::authenticate(&state.pool, headers).await {
        Ok(v) => v,
        Err(_) => return Err(Box::new(unavailable(id))),
    };
    match super::application::authorize(
        &state.student_repository,
        user,
        request_uuid(id),
        "view",
        action,
    )
    .await
    {
        Ok(()) => user.ok_or_else(|| Box::new(unavailable(id))),
        Err(super::application::ReadFailure::Unauthenticated) => Err(Box::new(error(
            StatusCode::UNAUTHORIZED,
            id,
            "UNAUTHENTICATED",
            "Sesi tidak valid.",
        ))),
        Err(super::application::ReadFailure::Forbidden) => Err(Box::new(error(
            StatusCode::FORBIDDEN,
            id,
            "FORBIDDEN",
            "Akses ditolak.",
        ))),
        Err(_) => Err(Box::new(unavailable(id))),
    }
}
pub async fn list(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    query: Result<Query<ListQuery>, QueryRejection>,
) -> Response {
    let user = match authorize(&state, &headers, &id, "student.list").await {
        Ok(u) => u,
        Err(r) => return *r,
    };
    let Some(q) = query.ok().and_then(|Query(q)| q.validate()) else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_QUERY",
            "Parameter tidak valid.",
        );
    };
    let (students, total) = match super::application::list_students(
        &state.student_repository,
        user,
        request_uuid(&id),
        &q,
    )
    .await
    {
        Ok(v) => v,
        Err(_) => return unavailable(&id),
    };
    let total_pages = total / q.limit + i64::from(total % q.limit != 0);
    result(
        StatusCode::OK,
        json!({"data":students,"meta":{"requestId":id.0,"pagination":{"page":q.page,"limit":q.limit,"total":total,"totalPages":total_pages}}}),
    )
}
pub async fn detail(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
) -> Response {
    let user = match authorize(&state, &headers, &id, "student.detail").await {
        Ok(u) => u,
        Err(r) => return *r,
    };
    let Ok(Path(student_id)) = path else {
        return invalid(&id);
    };
    match super::application::student_detail(
        &state.student_repository,
        user,
        request_uuid(&id),
        student_id,
    )
    .await
    {
        Ok(value) => result(
            StatusCode::OK,
            json!({"data":value,"meta":{"requestId":id.0}}),
        ),
        Err(super::application::ReadFailure::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Data tidak ditemukan.",
        ),
        Err(_) => unavailable(&id),
    }
}

pub async fn history(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
    query: Result<Query<HistoryQuery>, QueryRejection>,
) -> Response {
    let user = match authorize(&state, &headers, &id, "student.history").await {
        Ok(u) => u,
        Err(r) => return *r,
    };
    let Ok(Path(student)) = path else {
        return invalid(&id);
    };
    let Some(q) = query.ok().and_then(|Query(q)| q.validate()) else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_QUERY",
            "Parameter tidak valid.",
        );
    };
    let (rows, total) = match super::application::student_history(
        &state.student_repository,
        user,
        request_uuid(&id),
        student,
        &q,
    )
    .await
    {
        Ok(v) => v,
        Err(super::application::ReadFailure::NotFound) => {
            return error(
                StatusCode::NOT_FOUND,
                &id,
                "NOT_FOUND",
                "Data tidak ditemukan.",
            );
        }
        Err(_) => return unavailable(&id),
    };
    result(
        StatusCode::OK,
        json!({"data":rows,"meta":{"requestId":id.0,"pagination":{"page":q.page,"limit":q.limit,"total":total,"totalPages":total/q.limit+i64::from(total%q.limit!=0)}}}),
    )
}

/// Read-only legacy attendance records; health notes are deliberately omitted.
pub async fn attendance_history(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
    query: Result<Query<HistoryQuery>, QueryRejection>,
) -> Response {
    let user = match authorize(&state, &headers, &id, "student.attendance_history").await {
        Ok(user) => user,
        Err(response) => return *response,
    };
    let Ok(Path(student)) = path else {
        return invalid(&id);
    };
    let Some(q) = query.ok().and_then(|Query(q)| q.validate()) else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_QUERY",
            "Parameter tidak valid.",
        );
    };
    match super::application::student_attendance_history(
        &state.student_repository,
        user,
        request_uuid(&id),
        student,
        &q,
    )
    .await
    {
        Ok((rows, total)) => result(
            StatusCode::OK,
            json!({"data":rows,"meta":{"requestId":id.0,"pagination":{"page":q.page,"limit":q.limit,"total":total,"totalPages":total/q.limit+i64::from(total%q.limit!=0)}}}),
        ),
        Err(super::application::ReadFailure::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Data tidak ditemukan.",
        ),
        Err(_) => unavailable(&id),
    }
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct MemberSearch {
    search: String,
}
pub async fn search_members(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    body: Result<Json<MemberSearch>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let initial = match auth::authenticate(&state.pool, &headers).await {
        Ok(Some(u)) => u,
        Ok(None) => {
            return error(
                StatusCode::UNAUTHORIZED,
                &id,
                "UNAUTHENTICATED",
                "Sesi tidak valid.",
            );
        }
        Err(_) => return unavailable(&id),
    };
    let (user, session_hash, csrf_hash) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
            Err(_) => return unavailable(&id),
        };
    if user != initial {
        return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
    }
    match super::application::authorize(
        &state.student_repository,
        Some(user),
        request_uuid(&id),
        "add",
        "student.member_search",
    )
    .await
    {
        Ok(()) => {}
        Err(super::application::ReadFailure::Forbidden) => {
            return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
        }
        Err(_) => return unavailable(&id),
    }
    let Ok(Json(body)) = body else {
        return invalid(&id);
    };
    let query = body.search.trim();
    let context = super::application::IdentityActor {
        actor: user,
        session: &session_hash,
        csrf: &csrf_hash,
        request: request_uuid(&id),
    };
    let data = match super::application::search_members(
        &state.student_repository,
        state.member_source.as_ref(),
        context,
        query,
    )
    .await
    {
        Ok(v) => v,
        Err(e) => return identity_error(e, &id),
    };
    result(
        StatusCode::OK,
        json!({"data":data,"meta":{"requestId":id.0}}),
    )
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateStudentInput {
    member_id: String,
    dormitory_id: Uuid,
}
pub async fn create_student(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    body: Result<Json<CreateStudentInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let initial = match auth::authenticate(&state.pool, &headers).await {
        Ok(Some(u)) => u,
        Ok(None) => {
            return error(
                StatusCode::UNAUTHORIZED,
                &id,
                "UNAUTHENTICATED",
                "Sesi tidak valid.",
            );
        }
        Err(_) => return unavailable(&id),
    };
    let (user, session_hash, csrf_hash) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
            Err(_) => return unavailable(&id),
        };
    if user != initial {
        return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
    }
    match super::application::authorize(
        &state.student_repository,
        Some(user),
        request_uuid(&id),
        "add",
        "student.create",
    )
    .await
    {
        Ok(()) => {}
        Err(super::application::ReadFailure::Forbidden) => {
            return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
        }
        Err(_) => return unavailable(&id),
    }
    let Ok(Json(input)) = body else {
        return invalid(&id);
    };
    let member_id = input.member_id.trim();
    let context = super::application::IdentityActor {
        actor: user,
        session: &session_hash,
        csrf: &csrf_hash,
        request: request_uuid(&id),
    };
    match super::application::create(
        &state.student_repository,
        state.member_source.as_ref(),
        context,
        member_id,
        input.dormitory_id,
    )
    .await
    {
        Ok(student) => {
            let mut response = result(
                StatusCode::CREATED,
                json!({"data":{"id":student},"meta":{"requestId":id.0}}),
            );
            if let Ok(loc) = HeaderValue::from_str(&format!("/api/v1/students/{student}")) {
                response.headers_mut().insert(header::LOCATION, loc);
            }
            response
        }
        Err(e) => identity_error(e, &id),
    }
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ExitStudentInput {
    exit_type: String,
    exit_date: String,
    exit_reason: Option<String>,
    exit_notes: Option<String>,
}
pub async fn exit_student(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
    body: Result<Json<ExitStudentInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let initial = match auth::authenticate(&state.pool, &headers).await {
        Ok(Some(u)) => u,
        Ok(None) => {
            return error(
                StatusCode::UNAUTHORIZED,
                &id,
                "UNAUTHENTICATED",
                "Sesi tidak valid.",
            );
        }
        Err(_) => return unavailable(&id),
    };
    let (user, session_hash, csrf_hash) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
            Err(_) => return unavailable(&id),
        };
    if user != initial {
        return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
    }
    match super::application::authorize(
        &state.student_repository,
        Some(user),
        request_uuid(&id),
        "edit",
        "student.exit",
    )
    .await
    {
        Ok(()) => {}
        Err(super::application::ReadFailure::Forbidden) => {
            return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
        }
        Err(_) => return unavailable(&id),
    }
    let Ok(Path(student)) = path else {
        return invalid(&id);
    };
    let Ok(Json(input)) = body else {
        return invalid(&id);
    };
    let reason = input
        .exit_reason
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty());
    let notes = input
        .exit_notes
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty());
    let command = super::application::ExitStudent {
        actor: user,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        student,
        exit_type: &input.exit_type,
        exit_date: &input.exit_date,
        reason,
        notes,
        request: request_uuid(&id),
    };
    write_response(
        super::application::exit(&state.student_repository, command).await,
        &id,
    )
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PlacementInput {
    date: String,
    dormitory_id: Uuid,
    class_id: Uuid,
    notes: Option<String>,
}
async fn place_student(
    state: AppState,
    id: RequestId,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
    body: Result<Json<PlacementInput>, axum::extract::rejection::JsonRejection>,
    assign: bool,
) -> Response {
    let action = if assign {
        "student.assign"
    } else {
        "student.reactivate"
    };
    let initial = match auth::authenticate(&state.pool, &headers).await {
        Ok(Some(u)) => u,
        Ok(None) => {
            return error(
                StatusCode::UNAUTHORIZED,
                &id,
                "UNAUTHENTICATED",
                "Sesi tidak valid.",
            );
        }
        Err(_) => return unavailable(&id),
    };
    let (user, session_hash, csrf_hash) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
            Err(_) => return unavailable(&id),
        };
    if user != initial {
        return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
    }
    match super::application::authorize(
        &state.student_repository,
        Some(user),
        request_uuid(&id),
        "edit",
        action,
    )
    .await
    {
        Ok(()) => {}
        Err(super::application::ReadFailure::Forbidden) => {
            return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
        }
        Err(_) => return unavailable(&id),
    }
    let Ok(Path(student)) = path else {
        return invalid(&id);
    };
    let Ok(Json(input)) = body else {
        return invalid(&id);
    };
    let notes = input
        .notes
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty());
    let command = super::application::ReactivateStudent {
        assign,
        actor: user,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        student,
        date: &input.date,
        dormitory: input.dormitory_id,
        class_id: input.class_id,
        notes,
        request: request_uuid(&id),
    };
    write_response(
        super::application::place(&state.student_repository, command).await,
        &id,
    )
}
pub async fn reactivate_student(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
    body: Result<Json<PlacementInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    place_student(state, id, headers, path, body, false).await
}
pub async fn assign_student(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
    body: Result<Json<PlacementInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    place_student(state, id, headers, path, body, true).await
}

pub async fn placement_options(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
) -> Response {
    let user = match auth::authenticate(&state.pool, &headers).await {
        Ok(Some(user)) => user,
        Ok(None) => {
            return error(
                StatusCode::UNAUTHORIZED,
                &id,
                "UNAUTHENTICATED",
                "Sesi tidak valid.",
            );
        }
        Err(_) => return unavailable(&id),
    };
    let options = match super::application::placement_choices(
        &state.student_repository,
        user,
        request_uuid(&id),
    )
    .await
    {
        Ok(v) => v,
        Err(super::application::ReadFailure::Forbidden) => {
            return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
        }
        Err(_) => return unavailable(&id),
    };
    result(
        StatusCode::OK,
        json!({"data":options,"meta":{"requestId":id.0}}),
    )
}

pub async fn refresh_identity(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
) -> Response {
    let initial = match auth::authenticate(&state.pool, &headers).await {
        Ok(Some(u)) => u,
        Ok(None) => {
            return error(
                StatusCode::UNAUTHORIZED,
                &id,
                "UNAUTHENTICATED",
                "Sesi tidak valid.",
            );
        }
        Err(_) => return unavailable(&id),
    };
    let (user, session_hash, csrf_hash) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
            Err(_) => return unavailable(&id),
        };
    if initial != user {
        return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
    }
    match super::application::authorize(
        &state.student_repository,
        Some(user),
        request_uuid(&id),
        "edit",
        "student.refresh_identity",
    )
    .await
    {
        Ok(()) => {}
        Err(super::application::ReadFailure::Forbidden) => {
            return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
        }
        Err(_) => return unavailable(&id),
    }
    let Ok(Path(student)) = path else {
        return invalid(&id);
    };
    let context = super::application::IdentityActor {
        actor: user,
        session: &session_hash,
        csrf: &csrf_hash,
        request: request_uuid(&id),
    };
    match super::application::refresh(
        &state.student_repository,
        state.member_source.as_ref(),
        context,
        student,
    )
    .await
    {
        Ok(()) => result(
            StatusCode::OK,
            json!({"data":{"updated":true},"meta":{"requestId":id.0}}),
        ),
        Err(e) => identity_error(e, &id),
    }
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateExternalMemberInput {
    external_member_id: Option<String>,
}

pub async fn update_external_member(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
    body: Result<Json<UpdateExternalMemberInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let initial = match auth::authenticate(&state.pool, &headers).await {
        Ok(Some(u)) => u,
        Ok(None) => {
            return error(
                StatusCode::UNAUTHORIZED,
                &id,
                "UNAUTHENTICATED",
                "Sesi tidak valid.",
            );
        }
        Err(_) => return unavailable(&id),
    };
    let (user, session_hash, csrf_hash) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
            Err(_) => return unavailable(&id),
        };
    if initial != user {
        return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
    }
    match super::application::authorize(
        &state.student_repository,
        Some(user),
        request_uuid(&id),
        "edit",
        "student.update_external_member",
    )
    .await
    {
        Ok(()) => {}
        Err(super::application::ReadFailure::Forbidden) => {
            return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
        }
        Err(_) => return unavailable(&id),
    }
    let Ok(Path(student)) = path else {
        return invalid(&id);
    };
    let Ok(Json(input)) = body else {
        return invalid(&id);
    };
    let member_id = input
        .external_member_id
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty());
    let command = super::application::UpdateExternalMember {
        actor: user,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        student,
        member_id,
        request: request_uuid(&id),
    };
    write_response(
        super::application::update_external_member(&state.student_repository, command).await,
        &id,
    )
}

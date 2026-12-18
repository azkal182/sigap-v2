use super::application::{self, DormitoryListQuery, Failure, ListQuery};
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
pub async fn list_dormitories(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    query: Result<Query<DormitoryListQuery>, QueryRejection>,
) -> Response {
    let actor = match auth::authenticate(&state.pool, &headers).await {
        Ok(v) => v,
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
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    match application::list(&state.academic_structure_repository, actor, request, &q).await {
        Ok((items, total)) => respond(
            StatusCode::OK,
            json!({"data":items,"meta":{"requestId":id.0,"pagination":{"page":q.page,"limit":q.limit,"total":total,"totalPages":total/q.limit+i64::from(total%q.limit!=0)}}}),
        ),
        Err(Failure::Unauthenticated) => error(
            StatusCode::UNAUTHORIZED,
            &id,
            "UNAUTHENTICATED",
            "Sesi tidak valid.",
        ),
        Err(Failure::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Data tidak ditemukan.",
        ),
        Err(Failure::Forbidden) => error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
        Err(Failure::Unavailable) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateDormitoryInput {
    name: String,
    group_scope: String,
    level: i32,
}
pub async fn create_dormitory(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    body: Result<Json<CreateDormitoryInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let initial = match auth::authenticate(&state.pool, &headers).await {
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
    let (actor, session_hash, csrf_hash) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
            Err(_) => {
                return error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    &id,
                    "SERVICE_UNAVAILABLE",
                    "Layanan belum siap.",
                );
            }
        };
    if actor != initial {
        return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
    }
    let Ok(Json(body)) = body else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let command = application::CreateDormitory {
        actor,
        request,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        name: &body.name,
        group: &body.group_scope,
        level: body.level,
    };
    match application::create(&state.academic_structure_repository, command).await {
        Ok(target) => {
            let mut r = respond(
                StatusCode::CREATED,
                json!({"data":{"id":target},"meta":{"requestId":id.0}}),
            );
            if let Ok(v) = HeaderValue::from_str(&format!("/api/v1/dormitories/{target}")) {
                r.headers_mut().insert(header::LOCATION, v);
            }
            r
        }
        Err(application::DormitoryWriteFailure::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Data asrama tidak valid. Pastikan nama terisi dan level minimal 1.",
        ),
        Err(application::DormitoryWriteFailure::Conflict) => error(
            StatusCode::CONFLICT,
            &id,
            "CONFLICT",
            "Nama asrama sudah terdaftar pada kelompok tersebut.",
        ),
        Err(application::DormitoryWriteFailure::Forbidden) => {
            error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.")
        }
        Err(application::DormitoryWriteFailure::Unavailable) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn dormitory_detail(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<axum::extract::Path<Uuid>, axum::extract::rejection::PathRejection>,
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
    let Ok(axum::extract::Path(target)) = path else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    match application::detail(&state.academic_structure_repository, actor, request, target).await {
        Ok(value) => respond(
            StatusCode::OK,
            json!({"data":value,"meta":{"requestId":id.0}}),
        ),
        Err(Failure::NotFound) => error(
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

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UpdateDormitoryInput {
    name: String,
    level: i32,
}
pub async fn update_dormitory(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<axum::extract::Path<Uuid>, axum::extract::rejection::PathRejection>,
    body: Result<Json<UpdateDormitoryInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let initial = match auth::authenticate(&state.pool, &headers).await {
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
    let (actor, session_hash, csrf_hash) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
            Err(_) => {
                return error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    &id,
                    "SERVICE_UNAVAILABLE",
                    "Layanan belum siap.",
                );
            }
        };
    if actor != initial {
        return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
    }
    let (Ok(axum::extract::Path(target)), Ok(Json(body))) = (path, body) else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let command = application::UpdateDormitory {
        actor,
        request,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        id: target,
        name: &body.name,
        level: body.level,
    };
    match application::update(&state.academic_structure_repository, command).await {
        Ok(()) => respond(
            StatusCode::OK,
            json!({"data":{"updated":true},"meta":{"requestId":id.0}}),
        ),
        Err(application::DormitoryWriteFailure::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Data asrama tidak valid. Pastikan nama terisi dan level minimal 1.",
        ),
        Err(application::DormitoryWriteFailure::Conflict) => error(
            StatusCode::CONFLICT,
            &id,
            "CONFLICT",
            "Nama asrama sudah terdaftar pada kelompok tersebut.",
        ),
        Err(application::DormitoryWriteFailure::Forbidden) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Data tidak ditemukan atau di luar cakupan.",
        ),
        Err(application::DormitoryWriteFailure::Unavailable) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TransferInput {
    student_ids: Vec<Uuid>,
    target_class_id: Uuid,
    date: String,
}
async fn move_students(
    state: AppState,
    id: RequestId,
    headers: HeaderMap,
    body: Result<Json<TransferInput>, axum::extract::rejection::JsonRejection>,
    promotion: bool,
) -> Response {
    let initial = match auth::authenticate(&state.pool, &headers).await {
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
    let (actor, session_hash, csrf_hash) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
            Err(_) => {
                return error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    &id,
                    "SERVICE_UNAVAILABLE",
                    "Layanan belum siap.",
                );
            }
        };
    if actor != initial {
        return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
    }
    let Ok(Json(body)) = body else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let command = application::TransferStudents {
        promotion,
        actor,
        request,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        students: &body.student_ids,
        target_class: body.target_class_id,
        date: &body.date,
    };
    match application::transfer(&state.academic_structure_repository, command).await {
        Ok(()) => respond(
            StatusCode::OK,
            json!({"data":{"updated":true},"meta":{"requestId":id.0}}),
        ),
        Err(application::TransferFailure::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        ),
        Err(application::TransferFailure::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Data tidak ditemukan atau di luar cakupan.",
        ),
        Err(application::TransferFailure::Conflict) => error(
            StatusCode::CONFLICT,
            &id,
            "CONFLICT",
            "Status atau riwayat memerlukan rekonsiliasi.",
        ),
        Err(application::TransferFailure::Unavailable) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn transfer_students(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    body: Result<Json<TransferInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    move_students(state, id, headers, body, false).await
}
pub async fn promote_students(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    body: Result<Json<TransferInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    move_students(state, id, headers, body, true).await
}

pub async fn dormitory_structure(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<axum::extract::Path<Uuid>, axum::extract::rejection::PathRejection>,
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
    let Ok(axum::extract::Path(target)) = path else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    match application::structure(&state.academic_structure_repository, actor, request, target).await
    {
        Ok(value) => respond(
            StatusCode::OK,
            json!({"data":value,"meta":{"requestId":id.0}}),
        ),
        Err(Failure::NotFound) => error(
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

pub async fn available_tracks(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<axum::extract::Path<Uuid>, axum::extract::rejection::PathRejection>,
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
    let Ok(axum::extract::Path(target)) = path else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    match application::available_tracks(
        &state.academic_structure_repository,
        actor,
        request,
        target,
    )
    .await
    {
        Ok(items) => respond(
            StatusCode::OK,
            json!({"data":items,"meta":{"requestId":id.0}}),
        ),
        Err(Failure::NotFound) => error(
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

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateSharedInput {
    name: String,
    target_days: Option<i32>,
}
async fn update_shared(
    state: AppState,
    id: RequestId,
    headers: HeaderMap,
    path: Result<axum::extract::Path<Uuid>, axum::extract::rejection::PathRejection>,
    body: Result<Json<UpdateSharedInput>, axum::extract::rejection::JsonRejection>,
    subject: bool,
) -> Response {
    let initial = match auth::authenticate(&state.pool, &headers).await {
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
    let (actor, session_hash, csrf_hash) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
            Err(_) => {
                return error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    &id,
                    "SERVICE_UNAVAILABLE",
                    "Layanan belum siap.",
                );
            }
        };
    if actor != initial {
        return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
    }
    let (Ok(axum::extract::Path(target)), Ok(Json(body))) = (path, body) else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    if subject == body.target_days.is_some() {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    }
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let command = application::UpdateShared {
        actor,
        request,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        id: target,
        name: &body.name,
        target_days: body.target_days,
        subject,
    };
    match application::update_shared(&state.academic_structure_repository, command).await {
        Ok(()) => respond(
            StatusCode::OK,
            json!({"data":{"updated":true},"meta":{"requestId":id.0}}),
        ),
        Err(application::CreateFailure::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        ),
        Err(application::CreateFailure::Forbidden) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Data tidak ditemukan atau di luar cakupan.",
        ),
        Err(application::CreateFailure::Unavailable) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}
pub async fn update_track(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<axum::extract::Path<Uuid>, axum::extract::rejection::PathRejection>,
    body: Result<Json<UpdateSharedInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    update_shared(state, id, headers, path, body, false).await
}
pub async fn update_subject(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<axum::extract::Path<Uuid>, axum::extract::rejection::PathRejection>,
    body: Result<Json<UpdateSharedInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    update_shared(state, id, headers, path, body, true).await
}

fn deserialize_optional_nullable_uuid<'de, D>(
    deserializer: D,
) -> Result<Option<Option<Uuid>>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    <Option<Uuid> as serde::Deserialize>::deserialize(deserializer).map(Some)
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateResourceInput {
    name: String,
    track_id: Option<Uuid>,
    level: Option<i32>,
    target_days: Option<i32>,
    teacher_name: Option<String>,
    homeroom_teacher_id: Option<Uuid>,
}
async fn create_resource(
    state: AppState,
    id: RequestId,
    headers: HeaderMap,
    path: Result<axum::extract::Path<Uuid>, axum::extract::rejection::PathRejection>,
    body: Result<Json<CreateResourceInput>, axum::extract::rejection::JsonRejection>,
    kind: application::ResourceKind,
) -> Response {
    use application::ResourceKind;
    let initial = match auth::authenticate(&state.pool, &headers).await {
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
    let (actor, session_hash, csrf_hash) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
            Err(_) => {
                return error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    &id,
                    "SERVICE_UNAVAILABLE",
                    "Layanan belum siap.",
                );
            }
        };
    if actor != initial {
        return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
    }
    let (Ok(axum::extract::Path(parent)), Ok(Json(body))) = (path, body) else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    let shape_ok = match kind {
        ResourceKind::Track => {
            body.track_id.is_none()
                && body.teacher_name.is_none()
                && body.homeroom_teacher_id.is_none()
                && body.level.is_some()
                && body.target_days.is_some()
        }
        ResourceKind::Class => {
            body.track_id.is_some() && body.level.is_none() && body.target_days.is_none()
        }
        ResourceKind::Subject => {
            body.track_id.is_none()
                && body.level.is_none()
                && body.target_days.is_none()
                && body.teacher_name.is_none()
                && body.homeroom_teacher_id.is_none()
        }
    };
    if !shape_ok {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    }
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let c = application::CreateResource {
        actor,
        request,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        parent,
        name: &body.name,
        kind,
        track: body.track_id,
        level: body.level,
        target_days: body.target_days,
        teacher: body.teacher_name.as_deref(),
        homeroom_teacher_id: body.homeroom_teacher_id,
    };
    match application::create_resource(&state.academic_structure_repository, c).await {
        Ok(target) => respond(
            StatusCode::CREATED,
            json!({"data":{"id":target},"meta":{"requestId":id.0}}),
        ),
        Err(application::CreateResourceFailure::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        ),
        Err(application::CreateResourceFailure::Forbidden) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Data tidak ditemukan atau di luar cakupan.",
        ),
        Err(application::CreateResourceFailure::ConflictTeacherBusy) => error(
            StatusCode::CONFLICT,
            &id,
            "CONFLICT",
            "Pengajar yang dipilih sudah menjadi wali kelas aktif pada kelas lain.",
        ),
        Err(application::CreateResourceFailure::Unavailable) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}
pub async fn create_track(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<axum::extract::Path<Uuid>, axum::extract::rejection::PathRejection>,
    body: Result<Json<CreateResourceInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    create_resource(
        state,
        id,
        headers,
        path,
        body,
        application::ResourceKind::Track,
    )
    .await
}
pub async fn create_class(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<axum::extract::Path<Uuid>, axum::extract::rejection::PathRejection>,
    body: Result<Json<CreateResourceInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    create_resource(
        state,
        id,
        headers,
        path,
        body,
        application::ResourceKind::Class,
    )
    .await
}
pub async fn create_subject(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<axum::extract::Path<Uuid>, axum::extract::rejection::PathRejection>,
    body: Result<Json<CreateResourceInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    create_resource(
        state,
        id,
        headers,
        path,
        body,
        application::ResourceKind::Subject,
    )
    .await
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateClassInput {
    name: String,
    teacher_name: Option<String>,
    active: bool,
    #[serde(default, deserialize_with = "deserialize_optional_nullable_uuid")]
    homeroom_teacher_id: Option<Option<Uuid>>,
}
pub async fn update_class(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<axum::extract::Path<Uuid>, axum::extract::rejection::PathRejection>,
    body: Result<Json<UpdateClassInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let initial = match auth::authenticate(&state.pool, &headers).await {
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
    let (actor, session_hash, csrf_hash) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
            Err(_) => {
                return error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    &id,
                    "SERVICE_UNAVAILABLE",
                    "Layanan belum siap.",
                );
            }
        };
    if actor != initial {
        return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
    }
    let (Ok(axum::extract::Path(target)), Ok(Json(body))) = (path, body) else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let c = application::UpdateClass {
        actor,
        request,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        id: target,
        name: &body.name,
        teacher: body.teacher_name.as_deref(),
        active: body.active,
        homeroom_teacher_id: body.homeroom_teacher_id,
    };
    match application::update_class(&state.academic_structure_repository, c).await {
        Ok(()) => respond(
            StatusCode::OK,
            json!({"data":{"updated":true},"meta":{"requestId":id.0}}),
        ),
        Err(application::ClassUpdateFailure::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        ),
        Err(application::ClassUpdateFailure::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Data tidak ditemukan atau di luar cakupan.",
        ),
        Err(application::ClassUpdateFailure::ConflictActiveStudents) => error(
            StatusCode::CONFLICT,
            &id,
            "CONFLICT",
            "Kelas masih memiliki santri aktif.",
        ),
        Err(application::ClassUpdateFailure::ConflictTeacherBusy) => error(
            StatusCode::CONFLICT,
            &id,
            "CONFLICT",
            "Pengajar yang dipilih sudah menjadi wali kelas aktif pada kelas lain.",
        ),
        Err(application::ClassUpdateFailure::Unavailable) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateSksInput {
    name: String,
    passing_grade: i32,
    valid_from: String,
    valid_to: Option<String>,
}
pub async fn create_sks(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<axum::extract::Path<Uuid>, axum::extract::rejection::PathRejection>,
    body: Result<Json<CreateSksInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let initial = match auth::authenticate(&state.pool, &headers).await {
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
    let (actor, session_hash, csrf_hash) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
            Err(_) => {
                return error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    &id,
                    "SERVICE_UNAVAILABLE",
                    "Layanan belum siap.",
                );
            }
        };
    if actor != initial {
        return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
    }
    let (Ok(axum::extract::Path(track)), Ok(Json(body))) = (path, body) else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let c = application::CreateSks {
        actor,
        request,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        track,
        name: &body.name,
        grade: body.passing_grade,
        start: &body.valid_from,
        end: body.valid_to.as_deref(),
    };
    match application::create_sks(&state.academic_structure_repository, c).await {
        Ok(target) => respond(
            StatusCode::CREATED,
            json!({"data":{"id":target},"meta":{"requestId":id.0}}),
        ),
        Err(application::CreateFailure::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        ),
        Err(application::CreateFailure::Forbidden) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Data tidak ditemukan atau di luar cakupan.",
        ),
        Err(application::CreateFailure::Unavailable) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LinkTrackInput {
    level: i32,
}
async fn link_track(
    state: AppState,
    id: RequestId,
    headers: HeaderMap,
    path: Result<axum::extract::Path<(Uuid, Uuid)>, axum::extract::rejection::PathRejection>,
    level: Option<i32>,
    reorder: bool,
) -> Response {
    let initial = match auth::authenticate(&state.pool, &headers).await {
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
    let (actor, session_hash, csrf_hash) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
            Err(_) => {
                return error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    &id,
                    "SERVICE_UNAVAILABLE",
                    "Layanan belum siap.",
                );
            }
        };
    if actor != initial {
        return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
    }
    let Ok(axum::extract::Path((dormitory, track))) = path else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let c = application::LinkTrack {
        reorder,
        actor,
        request,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        dormitory,
        track,
        level,
    };
    match application::link_track(&state.academic_structure_repository, c).await {
        Ok(()) => respond(
            StatusCode::OK,
            json!({"data":{"updated":true},"meta":{"requestId":id.0}}),
        ),
        Err(application::TransferFailure::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        ),
        Err(application::TransferFailure::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Data tidak ditemukan atau di luar cakupan.",
        ),
        Err(application::TransferFailure::Conflict) => error(
            StatusCode::CONFLICT,
            &id,
            "CONFLICT",
            "Hubungan atau kelas memerlukan rekonsiliasi.",
        ),
        Err(application::TransferFailure::Unavailable) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}
pub async fn attach_track(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<axum::extract::Path<(Uuid, Uuid)>, axum::extract::rejection::PathRejection>,
    body: Result<Json<LinkTrackInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let Ok(Json(body)) = body else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    link_track(state, id, headers, path, Some(body.level), false).await
}
pub async fn detach_track(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<axum::extract::Path<(Uuid, Uuid)>, axum::extract::rejection::PathRejection>,
) -> Response {
    link_track(state, id, headers, path, None, false).await
}

pub async fn archive_sks(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<axum::extract::Path<Uuid>, axum::extract::rejection::PathRejection>,
) -> Response {
    let initial = match auth::authenticate(&state.pool, &headers).await {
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
    let (actor, session_hash, csrf_hash) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
            Err(_) => {
                return error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    &id,
                    "SERVICE_UNAVAILABLE",
                    "Layanan belum siap.",
                );
            }
        };
    if actor != initial {
        return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
    }
    let Ok(axum::extract::Path(target)) = path else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let c = application::ArchiveSks {
        actor,
        request,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        id: target,
    };
    match application::archive_sks(&state.academic_structure_repository, c).await {
        Ok(()) => respond(
            StatusCode::OK,
            json!({"data":{"updated":true},"meta":{"requestId":id.0}}),
        ),
        Err(application::CreateFailure::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        ),
        Err(application::CreateFailure::Forbidden) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Data tidak ditemukan atau di luar cakupan.",
        ),
        Err(application::CreateFailure::Unavailable) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct VersionSksInput {
    name: String,
    passing_grade: i32,
    valid_from: String,
}
pub async fn version_sks(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<axum::extract::Path<Uuid>, axum::extract::rejection::PathRejection>,
    body: Result<Json<VersionSksInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let initial = match auth::authenticate(&state.pool, &headers).await {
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
    let (actor, session_hash, csrf_hash) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
            Err(_) => {
                return error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    &id,
                    "SERVICE_UNAVAILABLE",
                    "Layanan belum siap.",
                );
            }
        };
    if actor != initial {
        return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
    }
    let (Ok(axum::extract::Path(target)), Ok(Json(body))) = (path, body) else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let c = application::VersionSks {
        actor,
        request,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        id: target,
        name: &body.name,
        grade: body.passing_grade,
        start: &body.valid_from,
    };
    match application::version_sks(&state.academic_structure_repository, c).await {
        Ok(target) => respond(
            StatusCode::CREATED,
            json!({"data":{"id":target},"meta":{"requestId":id.0}}),
        ),
        Err(application::TransferFailure::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        ),
        Err(application::TransferFailure::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Data tidak ditemukan atau di luar cakupan.",
        ),
        Err(application::TransferFailure::Conflict) => error(
            StatusCode::CONFLICT,
            &id,
            "CONFLICT",
            "Versi SKS memerlukan rekonsiliasi.",
        ),
        Err(application::TransferFailure::Unavailable) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn reorder_track(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<axum::extract::Path<(Uuid, Uuid)>, axum::extract::rejection::PathRejection>,
    body: Result<Json<LinkTrackInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let Ok(Json(body)) = body else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    link_track(state, id, headers, path, Some(body.level), true).await
}

pub async fn sks_reconciliation(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    query: Result<Query<ListQuery>, QueryRejection>,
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
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    match application::reconciliation(&state.academic_structure_repository, actor, request, &q)
        .await
    {
        Ok((items, total)) => respond(
            StatusCode::OK,
            json!({"data":items,"meta":{"requestId":id.0,"pagination":{"page":q.page,"limit":q.limit,"total":total,"totalPages":total/q.limit+i64::from(total%q.limit!=0)}}}),
        ),
        Err(Failure::Forbidden) => error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MoveDormitoryInput {
    student_ids: Vec<Uuid>,
    target_dormitory_id: Uuid,
    date: String,
}
pub async fn move_dormitory(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    body: Result<Json<MoveDormitoryInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let initial = match auth::authenticate(&state.pool, &headers).await {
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
    let (actor, session_hash, csrf_hash) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
            Err(_) => {
                return error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    &id,
                    "SERVICE_UNAVAILABLE",
                    "Layanan belum siap.",
                );
            }
        };
    if actor != initial {
        return error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.");
    }
    let Ok(Json(body)) = body else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let c = application::MoveDormitory {
        actor,
        request,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        students: &body.student_ids,
        target_dormitory: body.target_dormitory_id,
        date: &body.date,
    };
    match application::move_dormitory(&state.academic_structure_repository, c).await {
        Ok(()) => respond(
            StatusCode::OK,
            json!({"data":{"updated":true},"meta":{"requestId":id.0}}),
        ),
        Err(application::TransferFailure::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        ),
        Err(application::TransferFailure::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Data tidak ditemukan atau di luar cakupan.",
        ),
        Err(application::TransferFailure::Conflict) => error(
            StatusCode::CONFLICT,
            &id,
            "CONFLICT",
            "Status atau riwayat memerlukan rekonsiliasi.",
        ),
        Err(application::TransferFailure::Unavailable) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

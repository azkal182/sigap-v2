use super::{application::ListQuery, infrastructure as db};
use crate::{
    app::AppState,
    modules::access,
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
        Ok(Some(user)) => user,
        Ok(None) => {
            if db::audit(&state.pool, None, request_uuid(id), action, "denied")
                .await
                .is_err()
            {
                return Err(Box::new(unavailable(id)));
            }
            return Err(Box::new(error(
                StatusCode::UNAUTHORIZED,
                id,
                "UNAUTHENTICATED",
                "Sesi tidak valid.",
            )));
        }
        Err(_) => return Err(Box::new(unavailable(id))),
    };
    match access::can_view_students(&state.pool, user).await {
        Ok(true) => Ok(user),
        Ok(false) => {
            if db::audit(&state.pool, Some(user), request_uuid(id), action, "denied")
                .await
                .is_err()
            {
                return Err(Box::new(unavailable(id)));
            }
            Err(Box::new(error(
                StatusCode::FORBIDDEN,
                id,
                "FORBIDDEN",
                "Akses ditolak.",
            )))
        }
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
    let (students, total) = match db::list(&state.pool, user, &q).await {
        Ok(v) => v,
        Err(_) => return unavailable(&id),
    };
    if db::audit(
        &state.pool,
        Some(user),
        request_uuid(&id),
        "student.list",
        "allowed",
    )
    .await
    .is_err()
    {
        return unavailable(&id);
    }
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
    let student = match db::detail(&state.pool, user, student_id).await {
        Ok(v) => v,
        Err(_) => return unavailable(&id),
    };
    let outcome = if student.is_some() {
        "allowed"
    } else {
        "denied"
    };
    if db::audit(
        &state.pool,
        Some(user),
        request_uuid(&id),
        "student.detail",
        outcome,
    )
    .await
    .is_err()
    {
        return unavailable(&id);
    }
    match student {
        Some(value) => result(
            StatusCode::OK,
            json!({"data":value,"meta":{"requestId":id.0}}),
        ),
        None => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Data tidak ditemukan.",
        ),
    }
}

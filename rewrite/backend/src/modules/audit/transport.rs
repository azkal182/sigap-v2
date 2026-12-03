use super::{application::ListQuery, infrastructure as db};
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

fn respond(status: StatusCode, body: Value) -> Response {
    let mut r = (status, Json(body)).into_response();
    r.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    r
}
fn error(status: StatusCode, id: &RequestId, code: &str) -> Response {
    respond(
        status,
        json!({"error":{"code":code,"message":"Permintaan tidak dapat diproses.","details":[]},"meta":{"requestId":id.0}}),
    )
}
fn request(id: &RequestId) -> Uuid {
    Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4())
}
async fn authorize(
    state: &AppState,
    headers: &HeaderMap,
    id: &RequestId,
    action: &str,
) -> Result<Uuid, Box<Response>> {
    let actor = match auth::authenticate(&state.pool, headers).await {
        Ok(v) => v,
        Err(_) => {
            return Err(Box::new(error(
                StatusCode::SERVICE_UNAVAILABLE,
                id,
                "SERVICE_UNAVAILABLE",
            )));
        }
    };
    let permitted = match actor {
        Some(u) => match db::allowed(&state.pool, u).await {
            Ok(v) => v,
            Err(_) => {
                return Err(Box::new(error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    id,
                    "SERVICE_UNAVAILABLE",
                )));
            }
        },
        None => false,
    };
    if !permitted {
        if db::audit(&state.pool, actor, request(id), action, "denied")
            .await
            .is_err()
        {
            return Err(Box::new(error(
                StatusCode::SERVICE_UNAVAILABLE,
                id,
                "SERVICE_UNAVAILABLE",
            )));
        }
        return Err(Box::new(if actor.is_some() {
            error(StatusCode::FORBIDDEN, id, "FORBIDDEN")
        } else {
            error(StatusCode::UNAUTHORIZED, id, "UNAUTHENTICATED")
        }));
    }
    Ok(actor.expect("permitted implies actor"))
}
pub async fn list(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    query: Result<Query<ListQuery>, QueryRejection>,
) -> Response {
    let actor = match authorize(&state, &headers, &id, "audit.list").await {
        Ok(v) => v,
        Err(r) => return *r,
    };
    let Some(q) = query.ok().and_then(|Query(q)| q.validate()) else {
        return error(StatusCode::BAD_REQUEST, &id, "INVALID_QUERY");
    };
    match db::list(&state.pool, actor, request(&id), &q).await {
        Ok(Some((rows, total))) => respond(
            StatusCode::OK,
            json!({"data":rows,"meta":{"requestId":id.0,"pagination":{"page":q.page,"limit":q.limit,"total":total,"totalPages":total/q.limit+i64::from(total%q.limit!=0)}}}),
        ),
        Ok(None) => {
            if db::audit(
                &state.pool,
                Some(actor),
                request(&id),
                "audit.list",
                "denied",
            )
            .await
            .is_err()
            {
                return error(StatusCode::SERVICE_UNAVAILABLE, &id, "SERVICE_UNAVAILABLE");
            }
            error(StatusCode::FORBIDDEN, &id, "FORBIDDEN")
        }
        Err(_) => error(StatusCode::SERVICE_UNAVAILABLE, &id, "SERVICE_UNAVAILABLE"),
    }
}
pub async fn detail(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
) -> Response {
    let actor = match authorize(&state, &headers, &id, "audit.detail").await {
        Ok(v) => v,
        Err(r) => return *r,
    };
    let Ok(Path(event)) = path else {
        return error(StatusCode::BAD_REQUEST, &id, "INVALID_REQUEST");
    };
    match db::detail(&state.pool, actor, request(&id), event).await {
        Ok(Some(Some(row))) => respond(
            StatusCode::OK,
            json!({"data":row,"meta":{"requestId":id.0}}),
        ),
        Ok(Some(None)) => error(StatusCode::NOT_FOUND, &id, "NOT_FOUND"),
        Ok(None) => {
            if db::audit(
                &state.pool,
                Some(actor),
                request(&id),
                "audit.detail",
                "denied",
            )
            .await
            .is_err()
            {
                return error(StatusCode::SERVICE_UNAVAILABLE, &id, "SERVICE_UNAVAILABLE");
            }
            error(StatusCode::FORBIDDEN, &id, "FORBIDDEN")
        }
        Err(_) => error(StatusCode::SERVICE_UNAVAILABLE, &id, "SERVICE_UNAVAILABLE"),
    }
}

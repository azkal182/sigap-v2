use super::{
    application::ListEventsQuery,
    infrastructure::{self as db, RetryOutcome},
};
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

async fn authorize_read(
    state: &AppState,
    headers: &HeaderMap,
    id: &RequestId,
    action: &str,
    target: Option<Uuid>,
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
        if db::audit(&state.pool, actor, request(id), action, "denied", target)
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

pub async fn summary(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
) -> Response {
    let actor = match authorize_read(&state, &headers, &id, "shadow.summary", None).await {
        Ok(v) => v,
        Err(r) => return *r,
    };
    match db::summary(&state.pool, actor, request(&id)).await {
        Ok(Some(data)) => respond(
            StatusCode::OK,
            json!({"data": data, "meta": {"requestId": id.0}}),
        ),
        Ok(None) => {
            if db::audit(
                &state.pool,
                Some(actor),
                request(&id),
                "shadow.summary",
                "denied",
                None,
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

pub async fn list_events(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    query: Result<Query<ListEventsQuery>, QueryRejection>,
) -> Response {
    let actor = match authorize_read(&state, &headers, &id, "shadow.events_list", None).await {
        Ok(v) => v,
        Err(r) => return *r,
    };
    let Some(q) = query.ok().and_then(|Query(q)| q.validate()) else {
        return error(StatusCode::BAD_REQUEST, &id, "INVALID_QUERY");
    };
    match db::list_events(&state.pool, actor, request(&id), &q).await {
        Ok(Some((rows, total))) => respond(
            StatusCode::OK,
            json!({
                "data": rows,
                "meta": {
                    "requestId": id.0,
                    "pagination": {
                        "page": q.page,
                        "limit": q.limit,
                        "total": total,
                        "totalPages": total / q.limit + i64::from(total % q.limit != 0)
                    }
                }
            }),
        ),
        Ok(None) => {
            if db::audit(
                &state.pool,
                Some(actor),
                request(&id),
                "shadow.events_list",
                "denied",
                None,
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

pub async fn event_detail(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
) -> Response {
    let event_id = match path {
        Ok(Path(v)) => v,
        Err(_) => {
            let _ = authorize_read(&state, &headers, &id, "shadow.event_detail", None).await;
            return error(StatusCode::BAD_REQUEST, &id, "INVALID_REQUEST");
        }
    };
    let actor =
        match authorize_read(&state, &headers, &id, "shadow.event_detail", Some(event_id)).await {
            Ok(v) => v,
            Err(r) => return *r,
        };
    match db::event_detail(&state.pool, actor, request(&id), event_id).await {
        Ok(Some(Some(row))) => respond(
            StatusCode::OK,
            json!({"data": row, "meta": {"requestId": id.0}}),
        ),
        Ok(Some(None)) => error(StatusCode::NOT_FOUND, &id, "NOT_FOUND"),
        Ok(None) => {
            if db::audit(
                &state.pool,
                Some(actor),
                request(&id),
                "shadow.event_detail",
                "denied",
                Some(event_id),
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

pub async fn retry_event(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
) -> Response {
    let mut_auth =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(v) => v,
            Err(_) => return error(StatusCode::SERVICE_UNAVAILABLE, &id, "SERVICE_UNAVAILABLE"),
        };
    let Some((actor, session, csrf)) = mut_auth else {
        let _ = db::audit(
            &state.pool,
            None,
            request(&id),
            "shadow.event_retry",
            "denied",
            None,
        )
        .await;
        return error(StatusCode::UNAUTHORIZED, &id, "UNAUTHENTICATED");
    };
    let Ok(Path(event_id)) = path else {
        return error(StatusCode::BAD_REQUEST, &id, "INVALID_REQUEST");
    };
    match db::retry_event(&state.pool, actor, &session, &csrf, request(&id), event_id).await {
        Ok(RetryOutcome::Retried(row)) => respond(
            StatusCode::OK,
            json!({"data": row, "meta": {"requestId": id.0}}),
        ),
        Ok(RetryOutcome::Forbidden) => error(StatusCode::FORBIDDEN, &id, "FORBIDDEN"),
        Ok(RetryOutcome::NotFound) => error(StatusCode::NOT_FOUND, &id, "NOT_FOUND"),
        Ok(RetryOutcome::Conflict) => error(StatusCode::CONFLICT, &id, "CONFLICT"),
        Err(_) => error(StatusCode::SERVICE_UNAVAILABLE, &id, "SERVICE_UNAVAILABLE"),
    }
}

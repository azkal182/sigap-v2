use super::{
    application::{
        CancelExamRegistrationInput, CreateExamRegistrationInput, ExamSksLookupQuery,
        ExamStudentLookupQuery, ListExamRegistrationsQuery, RecordExamResultInput,
    },
    infrastructure::{self as db, WriteOutcome},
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

fn request(id: &RequestId) -> Uuid {
    Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4())
}

pub async fn list(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    query: Result<Query<ListExamRegistrationsQuery>, QueryRejection>,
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
        let _ = db::audit(
            &state.pool,
            Some(actor),
            request(&id),
            "exam.registration_list",
            "denied",
            None,
        )
        .await;
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_QUERY",
            "Parameter tidak valid.",
        );
    };
    match db::list_registrations(&state.pool, actor, request(&id), &q).await {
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
                "exam.registration_list",
                "denied",
                None,
            )
            .await
            .is_err()
            {
                return error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    &id,
                    "SERVICE_UNAVAILABLE",
                    "Layanan belum siap.",
                );
            }
            error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.")
        }
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn create(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    body: Result<Json<CreateExamRegistrationInput>, JsonRejection>,
) -> Response {
    let (actor, session, csrf) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => {
                return error(
                    StatusCode::FORBIDDEN,
                    &id,
                    "FORBIDDEN",
                    "Sesi atau perlindungan permintaan tidak valid.",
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
    let Ok(Json(input)) = body else {
        let _ = db::audit(
            &state.pool,
            Some(actor),
            request(&id),
            "exam.registration_create",
            "denied",
            None,
        )
        .await;
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    if !input.valid() {
        let _ = db::audit(
            &state.pool,
            Some(actor),
            request(&id),
            "exam.registration_create",
            "denied",
            Some(input.student_id),
        )
        .await;
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Data pendaftaran ujian tidak valid.",
        );
    }
    match db::create_registration(&state.pool, actor, &session, &csrf, request(&id), &input).await {
        Ok(WriteOutcome::Ok(row)) => respond(
            StatusCode::CREATED,
            json!({"data": row, "meta": {"requestId": id.0}}),
        ),
        Ok(WriteOutcome::Forbidden) => {
            error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.")
        }
        Ok(WriteOutcome::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Santri aktif atau versi SKS tidak ditemukan dalam cakupan Anda.",
        ),
        Ok(WriteOutcome::Conflict) => error(
            StatusCode::CONFLICT,
            &id,
            "CONFLICT",
            "Santri sudah terdaftar untuk SKS tersebut pada tanggal yang sama.",
        ),
        Ok(WriteOutcome::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Data pendaftaran ujian tidak valid.",
        ),
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn cancel(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
    body: Result<Json<CancelExamRegistrationInput>, JsonRejection>,
) -> Response {
    let (actor, session, csrf) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => {
                return error(
                    StatusCode::FORBIDDEN,
                    &id,
                    "FORBIDDEN",
                    "Sesi atau perlindungan permintaan tidak valid.",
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
    let (Ok(Path(reg_id)), Ok(Json(input))) = (path, body) else {
        let _ = db::audit(
            &state.pool,
            Some(actor),
            request(&id),
            "exam.registration_cancel",
            "denied",
            None,
        )
        .await;
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    if !input.valid() {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Revisi tidak valid.",
        );
    }
    match db::cancel_registration(
        &state.pool,
        actor,
        &session,
        &csrf,
        request(&id),
        reg_id,
        &input,
    )
    .await
    {
        Ok(WriteOutcome::Ok(row)) => respond(
            StatusCode::OK,
            json!({"data": row, "meta": {"requestId": id.0}}),
        ),
        Ok(WriteOutcome::Forbidden) => {
            error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.")
        }
        Ok(WriteOutcome::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Pendaftaran ujian tidak ditemukan dalam cakupan Anda.",
        ),
        Ok(WriteOutcome::Conflict) => error(
            StatusCode::CONFLICT,
            &id,
            "CONFLICT",
            "Hanya pendaftaran berstatus PENDING yang dapat dibatalkan atau revisi berubah.",
        ),
        Ok(WriteOutcome::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        ),
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn upsert_result(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
    body: Result<Json<RecordExamResultInput>, JsonRejection>,
) -> Response {
    let (actor, session, csrf) =
        match auth::authenticate_write(&state.pool, &headers, state.web_origin.as_deref()).await {
            Ok(Some(v)) => v,
            Ok(None) => {
                return error(
                    StatusCode::FORBIDDEN,
                    &id,
                    "FORBIDDEN",
                    "Sesi atau perlindungan permintaan tidak valid.",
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
    let (Ok(Path(reg_id)), Ok(Json(input))) = (path, body) else {
        let _ = db::audit(
            &state.pool,
            Some(actor),
            request(&id),
            "exam.result_record",
            "denied",
            None,
        )
        .await;
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    if !input.valid() {
        let _ = db::audit(
            &state.pool,
            Some(actor),
            request(&id),
            "exam.result_record",
            "denied",
            Some(reg_id),
        )
        .await;
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Nilai harus antara 0 sampai 100.",
        );
    }
    match db::upsert_result(
        &state.pool,
        actor,
        &session,
        &csrf,
        request(&id),
        reg_id,
        &input,
    )
    .await
    {
        Ok(WriteOutcome::Ok(row)) => respond(
            StatusCode::OK,
            json!({"data": row, "meta": {"requestId": id.0}}),
        ),
        Ok(WriteOutcome::Forbidden) => {
            error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.")
        }
        Ok(WriteOutcome::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Pendaftaran ujian tidak ditemukan dalam cakupan Anda.",
        ),
        Ok(WriteOutcome::Conflict) => error(
            StatusCode::CONFLICT,
            &id,
            "CONFLICT",
            "Pendaftaran dibatalkan atau revisi telah berubah; muat ulang.",
        ),
        Ok(WriteOutcome::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Alasan koreksi wajib diisi untuk mengubah nilai yang sudah tersimpan.",
        ),
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn student_progress(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    path: Result<Path<Uuid>, PathRejection>,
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
    let Ok(Path(student_id)) = path else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "ID santri tidak valid.",
        );
    };
    match db::student_progress(&state.pool, actor, request(&id), student_id).await {
        Ok(WriteOutcome::Ok(payload)) => respond(
            StatusCode::OK,
            json!({"data": payload, "meta": {"requestId": id.0}}),
        ),
        Ok(WriteOutcome::Forbidden) => {
            error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.")
        }
        Ok(WriteOutcome::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Santri tidak ditemukan dalam cakupan Anda.",
        ),
        _ => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn lookup_students(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    query: Result<Query<ExamStudentLookupQuery>, QueryRejection>,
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
        let _ = db::audit(
            &state.pool,
            Some(actor),
            request(&id),
            "exam.student_lookup",
            "denied",
            None,
        )
        .await;
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_QUERY",
            "Parameter pencarian tidak valid.",
        );
    };
    match db::lookup_students(&state.pool, actor, request(&id), &q).await {
        Ok(Some(rows)) => respond(
            StatusCode::OK,
            json!({"data": rows, "meta": {"requestId": id.0}}),
        ),
        Ok(None) => {
            if db::audit(
                &state.pool,
                Some(actor),
                request(&id),
                "exam.student_lookup",
                "denied",
                None,
            )
            .await
            .is_err()
            {
                return error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    &id,
                    "SERVICE_UNAVAILABLE",
                    "Layanan belum siap.",
                );
            }
            error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.")
        }
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn lookup_sks_versions(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    query: Result<Query<ExamSksLookupQuery>, QueryRejection>,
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
        let _ = db::audit(
            &state.pool,
            Some(actor),
            request(&id),
            "exam.sks_lookup",
            "denied",
            None,
        )
        .await;
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_QUERY",
            "Parameter pencarian SKS tidak valid.",
        );
    };
    match db::lookup_sks_versions(&state.pool, actor, request(&id), &q).await {
        Ok(Some(rows)) => respond(
            StatusCode::OK,
            json!({"data": rows, "meta": {"requestId": id.0}}),
        ),
        Ok(None) => {
            if db::audit(
                &state.pool,
                Some(actor),
                request(&id),
                "exam.sks_lookup",
                "denied",
                None,
            )
            .await
            .is_err()
            {
                return error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    &id,
                    "SERVICE_UNAVAILABLE",
                    "Layanan belum siap.",
                );
            }
            error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.")
        }
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

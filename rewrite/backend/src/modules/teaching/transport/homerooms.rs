use super::*;

pub async fn get_homeroom(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    Path(class_id): Path<String>,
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
    let Ok(class_id) = Uuid::parse_str(&class_id) else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "ID kelas tidak valid.",
        );
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    match application::get_homeroom(&state.teaching_repository, actor, request, class_id).await {
        Ok(application::ReadSubstitute::Found(value)) => respond(
            StatusCode::OK,
            json!({"data":value,"meta":{"requestId":id.0}}),
        ),
        Ok(application::ReadSubstitute::Unauthenticated) => error(
            StatusCode::UNAUTHORIZED,
            &id,
            "UNAUTHENTICATED",
            "Sesi tidak valid.",
        ),
        Ok(application::ReadSubstitute::Forbidden) => {
            error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.")
        }
        Ok(application::ReadSubstitute::NotFound) => error(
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

pub async fn assign_homeroom(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    Path(class_id): Path<String>,
    body: Result<Json<application::AssignHomeroomInput>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let (actor, session_hash, csrf_hash) =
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
    let Ok(class_id) = Uuid::parse_str(&class_id) else {
        return invalid_write(
            &state,
            &id,
            actor,
            "homeroom.assign",
            "ID kelas tidak valid.",
        )
        .await;
    };
    let Ok(Json(input)) = body else {
        return invalid_write(
            &state,
            &id,
            actor,
            "homeroom.assign",
            "Permintaan tidak valid.",
        )
        .await;
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let command = application::AssignHomeroom {
        actor,
        request,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        class_id,
        input: &input,
    };
    match application::assign_homeroom(&state.teaching_repository, command).await {
        Ok(application::CreateScheduleResult::Created(value)) => respond(
            StatusCode::OK,
            json!({"data":{"id":value},"meta":{"requestId":id.0}}),
        ),
        Ok(application::CreateScheduleResult::Forbidden) => {
            error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.")
        }
        Ok(application::CreateScheduleResult::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Data tidak ditemukan.",
        ),
        Ok(application::CreateScheduleResult::Stale) => error(
            StatusCode::CONFLICT,
            &id,
            "CONFLICT",
            "Pengajar sudah menjadi wali kelas lain.",
        ),
        _ => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn close_homeroom(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    Path(class_id): Path<String>,
) -> Response {
    let (actor, session_hash, csrf_hash) =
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
    let Ok(class_id) = Uuid::parse_str(&class_id) else {
        return invalid_write(
            &state,
            &id,
            actor,
            "homeroom.close",
            "ID kelas tidak valid.",
        )
        .await;
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let command = application::CloseHomeroom {
        actor,
        request,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        class_id,
    };
    match application::close_homeroom(&state.teaching_repository, command).await {
        Ok(application::CreateScheduleResult::Created(value)) => respond(
            StatusCode::OK,
            json!({"data":{"id":value},"meta":{"requestId":id.0}}),
        ),
        Ok(application::CreateScheduleResult::Forbidden) => {
            error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak.")
        }
        Ok(application::CreateScheduleResult::NotFound) => error(
            StatusCode::NOT_FOUND,
            &id,
            "NOT_FOUND",
            "Data tidak ditemukan.",
        ),
        _ => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

use super::*;

pub async fn schedule_reconciliation(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    query: Result<Query<ListQuery>, QueryRejection>,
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
    match application::schedule_reconciliation(&state.teaching_repository, actor, request, &q).await
    {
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
        Err(Failure::Forbidden) => error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
        Err(Failure::Unavailable) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn list_schedules(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    query: Result<Query<application::ScheduleQuery>, QueryRejection>,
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
    match application::schedules(&state.teaching_repository, actor, request, &q).await {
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
        Err(Failure::Forbidden) => error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
        Err(Failure::Unavailable) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn create_schedule(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    body: Result<Json<application::CreateScheduleInput>, axum::extract::rejection::JsonRejection>,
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
    let Ok(Json(input)) = body else {
        return invalid_write(
            &state,
            &id,
            actor,
            "schedule.create",
            "Permintaan tidak valid.",
        )
        .await;
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let command = application::CreateSchedule {
        actor,
        request,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        input: &input,
    };
    match application::create(&state.teaching_repository, command).await {
        Ok(application::CreateScheduleResult::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        ),
        Ok(application::CreateScheduleResult::Created(schedule)) => respond(
            StatusCode::CREATED,
            json!({"data":{"id":schedule},"meta":{"requestId":id.0}}),
        ),
        Ok(application::CreateScheduleResult::Conflicts(conflicts)) => respond(
            StatusCode::OK,
            json!({"data":{"conflicts":conflicts},"meta":{"requestId":id.0}}),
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
            "Daftar bentrok berubah atau melebihi batas. Periksa kembali.",
        ),
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn list_slots(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    query: Result<Query<ListQuery>, QueryRejection>,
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
    match application::slots(&state.teaching_repository, actor, request, &q).await {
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
        Err(Failure::Forbidden) => error(StatusCode::FORBIDDEN, &id, "FORBIDDEN", "Akses ditolak."),
        Err(Failure::Unavailable) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn create_slot(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    body: Result<Json<application::CreateSlotInput>, axum::extract::rejection::JsonRejection>,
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
    let Ok(Json(input)) = body else {
        return invalid_write(&state, &id, actor, "slot.create", "Permintaan tidak valid.").await;
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let command = application::CreateSlot {
        actor,
        request,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        input: &input,
    };
    match application::create_slot(&state.teaching_repository, command).await {
        Ok(application::CreateScheduleResult::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        ),
        Ok(application::CreateScheduleResult::Created(slot)) => respond(
            StatusCode::CREATED,
            json!({"data":{"id":slot},"meta":{"requestId":id.0}}),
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
            "Nomor slot sudah digunakan pada asrama ini.",
        ),
        _ => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn update_slot(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    Path(slot_id): Path<String>,
    body: Result<Json<application::UpdateSlotInput>, axum::extract::rejection::JsonRejection>,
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
    let Ok(slot_id) = Uuid::parse_str(&slot_id) else {
        return invalid_write(&state, &id, actor, "slot.update", "ID slot tidak valid.").await;
    };
    let Ok(Json(input)) = body else {
        return invalid_write(&state, &id, actor, "slot.update", "Permintaan tidak valid.").await;
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let command = application::UpdateSlot {
        actor,
        request,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        slot_id,
        input: &input,
    };
    match application::update_slot(&state.teaching_repository, command).await {
        Ok(application::CreateScheduleResult::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        ),
        Ok(application::CreateScheduleResult::Created(value)) => respond(
            StatusCode::OK,
            json!({"data":{"id":value},"meta":{"requestId":id.0}}),
        ),
        Ok(application::CreateScheduleResult::Conflicts(conflicts)) => respond(
            StatusCode::OK,
            json!({"data":{"conflicts":conflicts},"meta":{"requestId":id.0}}),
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
            "Daftar bentrok berubah atau data jadwal perlu rekonsiliasi.",
        ),
        Err(_) => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn close_schedule(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    Path(schedule_id): Path<String>,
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
    let Ok(schedule_id) = Uuid::parse_str(&schedule_id) else {
        return invalid_write(
            &state,
            &id,
            actor,
            "schedule.close",
            "ID jadwal tidak valid.",
        )
        .await;
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let command = application::CloseSchedule {
        actor,
        request,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        schedule_id,
    };
    match application::close_schedule(&state.teaching_repository, command).await {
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

pub async fn close_slot(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    Path(slot_id): Path<String>,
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
    let Ok(slot_id) = Uuid::parse_str(&slot_id) else {
        return invalid_write(&state, &id, actor, "slot.close", "ID slot tidak valid.").await;
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let command = application::CloseSlot {
        actor,
        request,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        slot_id,
    };
    match application::close_slot(&state.teaching_repository, command).await {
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
            "Slot masih digunakan jadwal aktif.",
        ),
        _ => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

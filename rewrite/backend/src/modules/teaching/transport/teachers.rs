use super::*;

pub async fn list_teachers(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    query: Result<Query<application::TeacherQuery>, QueryRejection>,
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
    match application::list(&state.teaching_repository, actor, request, &q).await {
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

pub async fn assign_substitute(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    Path(teacher_id): Path<String>,
    body: Result<Json<application::AssignSubstituteInput>, axum::extract::rejection::JsonRejection>,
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
    let Ok(teacher_id) = Uuid::parse_str(&teacher_id) else {
        return invalid_write(
            &state,
            &id,
            actor,
            "teacher.substitute",
            "ID pengajar tidak valid.",
        )
        .await;
    };
    let Ok(Json(input)) = body else {
        return invalid_write(
            &state,
            &id,
            actor,
            "teacher.substitute",
            "Permintaan tidak valid.",
        )
        .await;
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let command = application::AssignSubstitute {
        actor,
        request,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        teacher_id,
        input: &input,
    };
    match application::assign_substitute(&state.teaching_repository, command).await {
        Ok(application::CreateScheduleResult::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        ),
        Ok(application::CreateScheduleResult::Created(pair)) => respond(
            StatusCode::OK,
            json!({"data":{"id":pair},"meta":{"requestId":id.0}}),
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
            "Pengganti telah ditetapkan untuk pengajar lain.",
        ),
        _ => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn get_substitute(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    Path(teacher_id): Path<String>,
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
    let Ok(teacher_id) = Uuid::parse_str(&teacher_id) else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "ID pengajar tidak valid.",
        );
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    match application::get_substitute(&state.teaching_repository, actor, request, teacher_id).await
    {
        Ok(application::ReadSubstitute::Found(pair)) => respond(
            StatusCode::OK,
            json!({"data":pair,"meta":{"requestId":id.0}}),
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

pub async fn create_teacher(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    body: Result<Json<application::CreateTeacherInput>, axum::extract::rejection::JsonRejection>,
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
            "teacher.create",
            "Permintaan tidak valid.",
        )
        .await;
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let command = application::CreateTeacher {
        actor,
        request,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        input: &input,
    };
    match application::create_teacher(&state.teaching_repository, command).await {
        Ok(application::CreateScheduleResult::Invalid) => error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        ),
        Ok(application::CreateScheduleResult::Created(teacher)) => respond(
            StatusCode::CREATED,
            json!({"data":{"id":teacher},"meta":{"requestId":id.0}}),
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
            "Akun sudah terhubung dengan pengajar.",
        ),
        _ => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn update_teacher(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    Path(teacher_id): Path<String>,
    body: Result<Json<application::UpdateTeacherInput>, axum::extract::rejection::JsonRejection>,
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
    let Ok(teacher_id) = Uuid::parse_str(&teacher_id) else {
        return invalid_write(
            &state,
            &id,
            actor,
            "teacher.update",
            "ID pengajar tidak valid.",
        )
        .await;
    };
    let Ok(Json(input)) = body else {
        return invalid_write(
            &state,
            &id,
            actor,
            "teacher.update",
            "Permintaan tidak valid.",
        )
        .await;
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let command = application::UpdateTeacher {
        actor,
        request,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        teacher_id,
        input: &input,
    };
    match application::update_teacher(&state.teaching_repository, command).await {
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

pub async fn set_teacher_status(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    Path(teacher_id): Path<String>,
    body: Result<Json<application::SetTeacherStatusInput>, axum::extract::rejection::JsonRejection>,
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
    let Ok(teacher_id) = Uuid::parse_str(&teacher_id) else {
        return invalid_write(
            &state,
            &id,
            actor,
            "teacher.update",
            "ID pengajar tidak valid.",
        )
        .await;
    };
    let Ok(Json(input)) = body else {
        return invalid_write(
            &state,
            &id,
            actor,
            "teacher.update",
            "Permintaan tidak valid.",
        )
        .await;
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let command = application::SetTeacherStatus {
        actor,
        request,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        teacher_id,
        input: &input,
    };
    match application::set_teacher_status(&state.teaching_repository, command).await {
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
            "Pengajar masih mempunyai jadwal atau penugasan wali kelas aktif.",
        ),
        _ => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn set_teacher_dormitories(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    Path(teacher_id): Path<String>,
    body: Result<
        Json<application::SetTeacherDormitoriesInput>,
        axum::extract::rejection::JsonRejection,
    >,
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
    let Ok(teacher_id) = Uuid::parse_str(&teacher_id) else {
        return invalid_write(
            &state,
            &id,
            actor,
            "teacher.dormitories",
            "ID pengajar tidak valid.",
        )
        .await;
    };
    let Ok(Json(input)) = body else {
        return invalid_write(
            &state,
            &id,
            actor,
            "teacher.dormitories",
            "Permintaan tidak valid.",
        )
        .await;
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    let command = application::SetTeacherDormitories {
        actor,
        request,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        teacher_id,
        input: &input,
    };
    match application::set_teacher_dormitories(&state.teaching_repository, command).await {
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
            "Asrama masih digunakan jadwal atau penugasan wali kelas aktif.",
        ),
        _ => error(
            StatusCode::SERVICE_UNAVAILABLE,
            &id,
            "SERVICE_UNAVAILABLE",
            "Layanan belum siap.",
        ),
    }
}

pub async fn get_teacher(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    Path(teacher_id): Path<String>,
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
    let Ok(teacher_id) = Uuid::parse_str(&teacher_id) else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "ID pengajar tidak valid.",
        );
    };
    let request = Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4());
    match application::get_teacher(&state.teaching_repository, actor, request, teacher_id).await {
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

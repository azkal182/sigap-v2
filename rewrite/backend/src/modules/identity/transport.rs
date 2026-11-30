use super::{application as app, infrastructure as db};
use crate::{app::AppState, shared::observability::RequestId};
use axum::{
    Extension, Json,
    extract::{State, rejection::JsonRejection},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::sync::{Arc, OnceLock};
use subtle::ConstantTimeEq;
use tokio::sync::Semaphore;
use uuid::Uuid;

const DUMMY_HASH: &str = "$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy";
static VERIFY_SLOTS: OnceLock<Arc<Semaphore>> = OnceLock::new();
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct LoginInput {
    username: String,
    password: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ChangePasswordInput {
    current_password: String,
    new_password: String,
}
fn error(status: StatusCode, id: &RequestId, code: &str, message: &str) -> Response {
    let mut r = (
        status,
        Json(
            json!({"error":{"code":code,"message":message,"details":[]},"meta":{"requestId":id.0}}),
        ),
    )
        .into_response();
    r.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    r
}
fn denied(id: &RequestId) -> Response {
    error(
        StatusCode::UNAUTHORIZED,
        id,
        "UNAUTHENTICATED",
        "Kredensial atau sesi tidak valid.",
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
fn response(id: &RequestId, data: Value) -> Response {
    let mut r = Json(json!({"data":data,"meta":{"requestId":id.0}})).into_response();
    r.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    r
}
fn origin_valid(state: &AppState, headers: &HeaderMap) -> bool {
    match (
        &state.web_origin,
        headers.get(header::ORIGIN).and_then(|v| v.to_str().ok()),
    ) {
        (Some(expected), Some(actual)) => expected.as_ref() == actual,
        _ => false,
    }
}
fn cookie(headers: &HeaderMap) -> Option<&str> {
    let mut values = headers
        .get(header::COOKIE)?
        .to_str()
        .ok()?
        .split(';')
        .filter_map(|pair| pair.trim().strip_prefix("sigap_session="));
    let first = values.next()?;
    if values.next().is_some() || !app::valid_secret(first) {
        return None;
    }
    Some(first)
}
fn csrf(token: &str) -> String {
    app::digest(&format!("sigap-csrf-v1:{token}"))
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}
fn safe_bcrypt_hash(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 60
        && matches!(&bytes[..4], b"$2a$" | b"$2b$" | b"$2y$")
        && bytes[4..6].iter().all(u8::is_ascii_digit)
        && bytes[6] == b'$'
        && (4..=14).contains(&((bytes[4] - b'0') * 10 + bytes[5] - b'0'))
}
fn request_uuid(id: &RequestId) -> Uuid {
    Uuid::parse_str(&id.0).unwrap_or_else(|_| Uuid::new_v4())
}
async fn session_denied(state: &AppState, id: &RequestId, actor: Option<Uuid>) -> Response {
    if db::audit_session_denied(&state.pool, actor, request_uuid(id))
        .await
        .is_err()
    {
        return unavailable(id);
    }
    denied(id)
}

pub async fn login(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    input: Result<Json<LoginInput>, JsonRejection>,
) -> Response {
    if state.web_origin.is_none() {
        return unavailable(&id);
    }
    if !origin_valid(&state, &headers) {
        if db::audit_denied(&state.pool, request_uuid(&id))
            .await
            .is_err()
        {
            return unavailable(&id);
        }
        return error(
            StatusCode::FORBIDDEN,
            &id,
            "FORBIDDEN",
            "Permintaan ditolak.",
        );
    }
    let Ok(Json(input)) = input else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    if input.username.is_empty()
        || input.username.len() > 255
        || input.password.is_empty()
        || input.password.len() > 1024
    {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    }
    let key = app::digest(&format!("identity-login:{}", input.username));
    let global = app::digest("identity-login-global-v1");
    let global_attempts = match db::take_attempt(&state.pool, &global).await {
        Ok(n) => n,
        Err(_) => return unavailable(&id),
    };
    let attempts = if global_attempts <= 300 {
        match db::take_attempt(&state.pool, &key).await {
            Ok(n) => n,
            Err(_) => return unavailable(&id),
        }
    } else {
        0
    };
    if attempts > 10 || global_attempts > 300 {
        if db::audit_denied(&state.pool, request_uuid(&id))
            .await
            .is_err()
        {
            return unavailable(&id);
        }
        return error(
            StatusCode::TOO_MANY_REQUESTS,
            &id,
            "RATE_LIMITED",
            "Terlalu banyak percobaan.",
        );
    }
    let user = match db::find_user(&state.pool, &input.username).await {
        Ok(u) => u,
        Err(_) => return unavailable(&id),
    };
    let hash = user
        .as_ref()
        .filter(|u| u.enabled && safe_bcrypt_hash(&u.password_hash))
        .map(|u| u.password_hash.clone())
        .unwrap_or_else(|| DUMMY_HASH.to_owned());
    let Ok(permit) = VERIFY_SLOTS
        .get_or_init(|| Arc::new(Semaphore::new(4)))
        .clone()
        .try_acquire_owned()
    else {
        return unavailable(&id);
    };
    let hash_to_verify = hash.clone();
    let valid = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        bcrypt::verify(input.password, &hash_to_verify).unwrap_or(false)
    })
    .await
    .unwrap_or(false);
    let Some(user) = user.filter(|u| u.enabled && safe_bcrypt_hash(&u.password_hash) && valid)
    else {
        if db::audit_denied(&state.pool, request_uuid(&id))
            .await
            .is_err()
        {
            return unavailable(&id);
        }
        return denied(&id);
    };
    let token = app::new_secret();
    let csrf_token = csrf(&token);
    if db::create_session(
        &state.pool,
        user.id,
        &hash,
        &app::digest(&token),
        &app::digest(&csrf_token),
        request_uuid(&id),
    )
    .await
    .is_err()
    {
        return unavailable(&id);
    }
    let mut result = response(
        &id,
        json!({"user":{"id":user.id.to_string(),"username":user.username,"name":user.display_name,"role":user.role_id.zip(user.role_name).map(|(role_id,name)| json!({"id":role_id.to_string(),"name":name}))},"csrfToken":csrf_token}),
    );
    let secure = if state.environment.as_ref() == "production" {
        "; Secure"
    } else {
        ""
    };
    if let Ok(value) = HeaderValue::from_str(&format!(
        "sigap_session={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800{secure}"
    )) {
        result.headers_mut().append(header::SET_COOKIE, value);
    }
    result
}

pub async fn me(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
) -> Response {
    let Some(token) = cookie(&headers) else {
        return session_denied(&state, &id, None).await;
    };
    let session = match db::find_session(&state.pool, &app::digest(token)).await {
        Ok(Some(s)) => s,
        Ok(None) => return session_denied(&state, &id, None).await,
        Err(_) => return unavailable(&id),
    };
    response(
        &id,
        json!({"user":{"id":session.user_id.to_string(),"username":session.username,"name":session.display_name,"role":session.role_id.zip(session.role_name).map(|(role_id,name)| json!({"id":role_id.to_string(),"name":name}))},"csrfToken":csrf(token)}),
    )
}

pub async fn logout(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
) -> Response {
    if !origin_valid(&state, &headers) {
        if db::audit_session_denied(&state.pool, None, request_uuid(&id))
            .await
            .is_err()
        {
            return unavailable(&id);
        }
        return error(
            StatusCode::FORBIDDEN,
            &id,
            "FORBIDDEN",
            "Permintaan ditolak.",
        );
    }
    let Some(token) = cookie(&headers) else {
        return session_denied(&state, &id, None).await;
    };
    let session = match db::find_session(&state.pool, &app::digest(token)).await {
        Ok(Some(s)) => s,
        Ok(None) => return session_denied(&state, &id, None).await,
        Err(_) => return unavailable(&id),
    };
    let csrf_token = headers
        .get("x-csrf-token")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if !app::valid_secret(csrf_token)
        || !bool::from(app::digest(csrf_token).as_slice().ct_eq(&session.csrf_hash))
    {
        if db::audit_session_denied(&state.pool, Some(session.user_id), request_uuid(&id))
            .await
            .is_err()
        {
            return unavailable(&id);
        }
        return error(
            StatusCode::FORBIDDEN,
            &id,
            "FORBIDDEN",
            "Permintaan ditolak.",
        );
    }
    match db::revoke(
        &state.pool,
        &app::digest(token),
        session.user_id,
        request_uuid(&id),
    )
    .await
    {
        Ok(true) => {}
        Ok(false) => return denied(&id),
        Err(_) => return unavailable(&id),
    }
    let mut result = response(&id, json!({"loggedOut":true}));
    let secure = if state.environment.as_ref() == "production" {
        "; Secure"
    } else {
        ""
    };
    if let Ok(value) = HeaderValue::from_str(&format!(
        "sigap_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0{secure}"
    )) {
        result.headers_mut().append(header::SET_COOKIE, value);
    }
    result
}

pub async fn change_password(
    State(state): State<AppState>,
    Extension(id): Extension<RequestId>,
    headers: HeaderMap,
    input: Result<Json<ChangePasswordInput>, JsonRejection>,
) -> Response {
    if !origin_valid(&state, &headers) {
        if db::audit_session_denied(&state.pool, None, request_uuid(&id))
            .await
            .is_err()
        {
            return unavailable(&id);
        }
        return error(
            StatusCode::FORBIDDEN,
            &id,
            "FORBIDDEN",
            "Permintaan ditolak.",
        );
    }
    let Some(token) = cookie(&headers) else {
        return session_denied(&state, &id, None).await;
    };
    let session_hash = app::digest(token);
    let session = match db::find_session(&state.pool, &session_hash).await {
        Ok(Some(s)) => s,
        Ok(None) => return session_denied(&state, &id, None).await,
        Err(_) => return unavailable(&id),
    };
    let csrf_token = headers
        .get("x-csrf-token")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if !app::valid_secret(csrf_token)
        || !bool::from(app::digest(csrf_token).as_slice().ct_eq(&session.csrf_hash))
    {
        if db::audit_password_denied(&state.pool, session.user_id, request_uuid(&id))
            .await
            .is_err()
        {
            return unavailable(&id);
        }
        return error(
            StatusCode::FORBIDDEN,
            &id,
            "FORBIDDEN",
            "Permintaan ditolak.",
        );
    }
    let Ok(Json(input)) = input else {
        return error(
            StatusCode::BAD_REQUEST,
            &id,
            "INVALID_REQUEST",
            "Permintaan tidak valid.",
        );
    };
    if input.current_password.is_empty()
        || input.current_password.len() > 1024
        || input.new_password.len() < 8
        || input.new_password.len() > 72
    {
        return error(
            StatusCode::UNPROCESSABLE_ENTITY,
            &id,
            "VALIDATION_FAILED",
            "Password baru harus terdiri dari 8 sampai 72 byte.",
        );
    }
    if input.current_password == input.new_password {
        if db::audit_password_denied(&state.pool, session.user_id, request_uuid(&id))
            .await
            .is_err()
        {
            return unavailable(&id);
        }
        return error(
            StatusCode::UNPROCESSABLE_ENTITY,
            &id,
            "VALIDATION_FAILED",
            "Password baru harus berbeda dari password lama.",
        );
    }
    let key = app::digest(&format!("identity-password-change:{}", session.user_id));
    let attempts = match db::take_attempt(&state.pool, &key).await {
        Ok(n) => n,
        Err(_) => return unavailable(&id),
    };
    if attempts > 10 {
        if db::audit_password_denied(&state.pool, session.user_id, request_uuid(&id))
            .await
            .is_err()
        {
            return unavailable(&id);
        }
        return error(
            StatusCode::TOO_MANY_REQUESTS,
            &id,
            "RATE_LIMITED",
            "Terlalu banyak percobaan.",
        );
    }
    let user = match db::find_user(&state.pool, &session.username).await {
        Ok(Some(u))
            if u.enabled && u.id == session.user_id && safe_bcrypt_hash(&u.password_hash) =>
        {
            u
        }
        Ok(_) => return session_denied(&state, &id, None).await,
        Err(_) => return unavailable(&id),
    };
    let Ok(permit) = VERIFY_SLOTS
        .get_or_init(|| Arc::new(Semaphore::new(4)))
        .clone()
        .try_acquire_owned()
    else {
        return unavailable(&id);
    };
    let old_hash = user.password_hash;
    let verify_hash = old_hash.clone();
    let changed = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        if !bcrypt::verify(input.current_password, &verify_hash).unwrap_or(false) {
            return Ok(None);
        }
        bcrypt::non_truncating_hash(input.new_password, 12).map(Some)
    })
    .await;
    let new_hash = match changed {
        Ok(Ok(Some(value))) => value,
        Ok(Ok(None)) => {
            if db::audit_password_denied(&state.pool, session.user_id, request_uuid(&id))
                .await
                .is_err()
            {
                return unavailable(&id);
            }
            return denied(&id);
        }
        _ => return unavailable(&id),
    };
    match db::change_password(
        &state.pool,
        session.user_id,
        &session_hash,
        &old_hash,
        &new_hash,
        request_uuid(&id),
    )
    .await
    {
        Ok(true) => {}
        Ok(false) => return session_denied(&state, &id, None).await,
        Err(_) => return unavailable(&id),
    }
    let mut result = response(&id, json!({"changed":true,"reauthenticationRequired":true}));
    let secure = if state.environment.as_ref() == "production" {
        "; Secure"
    } else {
        ""
    };
    if let Ok(value) = HeaderValue::from_str(&format!(
        "sigap_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0{secure}"
    )) {
        result.headers_mut().append(header::SET_COOKIE, value);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bcrypt_cost_and_version_are_bounded() {
        assert!(safe_bcrypt_hash(DUMMY_HASH));
        assert!(!safe_bcrypt_hash(
            "$2b$31$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy"
        ));
        assert!(!safe_bcrypt_hash("invalid"));
    }

    #[test]
    fn duplicate_or_malformed_session_cookies_are_rejected() {
        let mut headers = HeaderMap::new();
        let secret = app::new_secret();
        headers.insert(
            header::COOKIE,
            format!("sigap_session={secret}; sigap_session={secret}")
                .parse()
                .unwrap(),
        );
        assert!(cookie(&headers).is_none());
        headers.insert(header::COOKIE, "sigap_session=invalid".parse().unwrap());
        assert!(cookie(&headers).is_none());
    }
}

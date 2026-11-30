use sqlx::{PgPool, Row};
use uuid::Uuid;

pub struct User {
    pub id: Uuid,
    pub username: String,
    pub display_name: String,
    pub password_hash: String,
    pub enabled: bool,
    pub role_id: Option<Uuid>,
    pub role_name: Option<String>,
}

pub async fn find_user(pool: &PgPool, username: &str) -> Result<Option<User>, sqlx::Error> {
    let row = sqlx::query("SELECT u.id, u.username, u.display_name, u.password_hash, u.enabled, r.id AS role_id, r.name AS role_name FROM identity_users u LEFT JOIN identity_roles r ON r.id = u.role_id WHERE u.username = $1")
        .bind(username).fetch_optional(pool).await?;
    row.map(|r| {
        Ok(User {
            id: r.try_get("id")?,
            username: r.try_get("username")?,
            display_name: r.try_get("display_name")?,
            password_hash: r.try_get("password_hash")?,
            enabled: r.try_get("enabled")?,
            role_id: r.try_get("role_id")?,
            role_name: r.try_get("role_name")?,
        })
    })
    .transpose()
}

pub async fn take_attempt(pool: &PgPool, key: &[u8]) -> Result<i32, sqlx::Error> {
    sqlx::query_scalar("INSERT INTO identity_login_limits (key_hash, window_start, attempts) VALUES ($1, now(), 1) ON CONFLICT (key_hash) DO UPDATE SET attempts = CASE WHEN identity_login_limits.window_start < now() - interval '1 minute' THEN 1 ELSE identity_login_limits.attempts + 1 END, window_start = CASE WHEN identity_login_limits.window_start < now() - interval '1 minute' THEN now() ELSE identity_login_limits.window_start END RETURNING attempts")
        .bind(key).fetch_one(pool).await
}

pub async fn audit_denied(pool: &PgPool, request_id: Uuid) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT INTO identity_audit_events (id, action, outcome, request_id) VALUES ($1, 'login', 'denied', $2)")
        .bind(Uuid::new_v4()).bind(request_id).execute(pool).await?;
    Ok(())
}

pub async fn audit_session_denied(
    pool: &PgPool,
    actor_id: Option<Uuid>,
    request_id: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT INTO identity_audit_events (id, actor_id, action, outcome, request_id) VALUES ($1, $2, 'session_denied', 'denied', $3)")
        .bind(Uuid::new_v4()).bind(actor_id).bind(request_id).execute(pool).await?;
    Ok(())
}

pub async fn create_session(
    pool: &PgPool,
    user_id: Uuid,
    password_hash: &str,
    token_hash: &[u8],
    csrf_hash: &[u8],
    request_id: Uuid,
) -> Result<(), sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query(
        "SELECT id FROM identity_users WHERE id = $1 AND enabled AND password_hash = $2 FOR UPDATE",
    )
    .bind(user_id)
    .bind(password_hash)
    .fetch_one(&mut *tx)
    .await?;
    sqlx::query("INSERT INTO identity_sessions (id, user_id, token_hash, csrf_hash, expires_at) VALUES ($1, $2, $3, $4, now() + interval '8 hours')")
        .bind(Uuid::new_v4()).bind(user_id).bind(token_hash).bind(csrf_hash).execute(&mut *tx).await?;
    sqlx::query("INSERT INTO identity_audit_events (id, actor_id, action, outcome, request_id) VALUES ($1, $2, 'login', 'success', $3)")
        .bind(Uuid::new_v4()).bind(user_id).bind(request_id).execute(&mut *tx).await?;
    tx.commit().await
}

pub struct Session {
    pub user_id: Uuid,
    pub username: String,
    pub display_name: String,
    pub csrf_hash: Vec<u8>,
    pub role_id: Option<Uuid>,
    pub role_name: Option<String>,
}

pub async fn find_session(
    pool: &PgPool,
    token_hash: &[u8],
) -> Result<Option<Session>, sqlx::Error> {
    let row = sqlx::query("SELECT u.id, u.username, u.display_name, s.csrf_hash, r.id AS role_id, r.name AS role_name FROM identity_sessions s JOIN identity_users u ON u.id = s.user_id LEFT JOIN identity_roles r ON r.id = u.role_id WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now() AND u.enabled")
        .bind(token_hash).fetch_optional(pool).await?;
    row.map(|r| {
        Ok(Session {
            user_id: r.try_get("id")?,
            username: r.try_get("username")?,
            display_name: r.try_get("display_name")?,
            csrf_hash: r.try_get("csrf_hash")?,
            role_id: r.try_get("role_id")?,
            role_name: r.try_get("role_name")?,
        })
    })
    .transpose()
}

pub async fn revoke(
    pool: &PgPool,
    token_hash: &[u8],
    user_id: Uuid,
    request_id: Uuid,
) -> Result<bool, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let changed = sqlx::query("UPDATE identity_sessions SET revoked_at = now() WHERE token_hash = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > now()")
        .bind(token_hash).bind(user_id).execute(&mut *tx).await?.rows_affected();
    if changed == 1 {
        sqlx::query("INSERT INTO identity_audit_events (id, actor_id, action, outcome, request_id) VALUES ($1, $2, 'logout', 'success', $3)")
            .bind(Uuid::new_v4()).bind(user_id).bind(request_id).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok(changed == 1)
}

pub async fn audit_password_denied(
    pool: &PgPool,
    actor: Uuid,
    request_id: Uuid,
) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT INTO identity_audit_events (id, actor_id, action, outcome, request_id) VALUES ($1, $2, 'password_change', 'denied', $3)")
        .bind(Uuid::new_v4()).bind(actor).bind(request_id).execute(pool).await?;
    Ok(())
}

pub async fn change_password(
    pool: &PgPool,
    user_id: Uuid,
    session_hash: &[u8],
    old_hash: &str,
    new_hash: &str,
    request_id: Uuid,
) -> Result<bool, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let user = sqlx::query(
        "SELECT id FROM identity_users WHERE id = $1 AND enabled AND password_hash = $2 FOR UPDATE",
    )
    .bind(user_id)
    .bind(old_hash)
    .fetch_optional(&mut *tx)
    .await?;
    if user.is_none() {
        return Ok(false);
    }
    let session = sqlx::query("SELECT id FROM identity_sessions WHERE user_id = $1 AND token_hash = $2 AND revoked_at IS NULL AND expires_at > now() FOR UPDATE")
        .bind(user_id).bind(session_hash).fetch_optional(&mut *tx).await?;
    if session.is_none() {
        return Ok(false);
    }
    sqlx::query("UPDATE identity_users SET password_hash = $2 WHERE id = $1")
        .bind(user_id)
        .bind(new_hash)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "UPDATE identity_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL",
    )
    .bind(user_id)
    .execute(&mut *tx)
    .await?;
    sqlx::query("INSERT INTO identity_audit_events (id, actor_id, action, outcome, request_id) VALUES ($1, $2, 'password_change', 'success', $3)")
        .bind(Uuid::new_v4()).bind(user_id).bind(request_id).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(true)
}

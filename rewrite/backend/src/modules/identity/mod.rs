pub(crate) mod admin;
mod application;
mod infrastructure;
pub(crate) mod transport;

/// Resolve an opaque token to its current server-side identity.
pub(crate) async fn authenticated_user_id(
    pool: &sqlx::PgPool,
    token: &str,
) -> Result<Option<uuid::Uuid>, sqlx::Error> {
    if !application::valid_secret(token) {
        return Ok(None);
    }
    Ok(
        infrastructure::find_session(pool, &application::digest(token))
            .await?
            .map(|session| session.user_id),
    )
}

pub(crate) async fn validate_csrf_session(
    pool: &sqlx::PgPool,
    token: &str,
    csrf: &str,
) -> Result<Option<(uuid::Uuid, Vec<u8>, Vec<u8>)>, sqlx::Error> {
    use subtle::ConstantTimeEq;
    if !application::valid_secret(token) || !application::valid_secret(csrf) {
        return Ok(None);
    }
    let token_hash = application::digest(token);
    let csrf_hash = application::digest(csrf);
    let Some(session) = infrastructure::find_session(pool, &token_hash).await? else {
        return Ok(None);
    };
    if !bool::from(csrf_hash.as_slice().ct_eq(&session.csrf_hash)) {
        return Ok(None);
    }
    Ok(Some((session.user_id, token_hash, csrf_hash)))
}

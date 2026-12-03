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

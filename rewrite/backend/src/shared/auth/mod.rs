use axum::http::{HeaderMap, header};
use sqlx::PgPool;
use uuid::Uuid;

use crate::modules::identity;

/// Resolve only a server-side, unexpired session; client headers never define actor or scope.
pub(crate) async fn authenticate(
    pool: &PgPool,
    headers: &HeaderMap,
) -> Result<Option<Uuid>, sqlx::Error> {
    let mut cookie_headers = headers.get_all(header::COOKIE).iter();
    let Some(header) = cookie_headers.next().and_then(|value| value.to_str().ok()) else {
        return Ok(None);
    };
    if cookie_headers.next().is_some() {
        return Ok(None);
    }
    let mut values = header
        .split(';')
        .filter_map(|pair| pair.trim().strip_prefix("sigap_session="));
    let Some(token) = values.next() else {
        return Ok(None);
    };
    if values.next().is_some() {
        return Ok(None);
    }
    identity::authenticated_user_id(pool, token).await
}

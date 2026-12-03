mod application;
mod infrastructure;
pub(crate) mod transport;

use sqlx::PgPool;
use uuid::Uuid;

/// User override takes precedence over the user's single role, as in legacy.
/// Missing users, roles, permissions and assignments never imply access.
pub(crate) async fn can_view_students(pool: &PgPool, user_id: Uuid) -> Result<bool, sqlx::Error> {
    infrastructure::has_permission(pool, user_id, "student", "view").await
}

pub(crate) use infrastructure::PgOwnAccess;

pub(crate) async fn can_add_students(pool: &PgPool, user_id: Uuid) -> Result<bool, sqlx::Error> {
    infrastructure::has_permission(pool, user_id, "student", "add").await
}

pub(crate) async fn can_edit_students(pool: &PgPool, user_id: Uuid) -> Result<bool, sqlx::Error> {
    infrastructure::has_permission(pool, user_id, "student", "edit").await
}

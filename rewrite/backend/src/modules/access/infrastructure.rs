use sqlx::PgPool;
use uuid::Uuid;

pub async fn has_permission(
    pool: &PgPool,
    user_id: Uuid,
    resource: &str,
    action: &str,
) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar::<_, bool>(
        "SELECT COALESCE((SELECT o.allow FROM access_user_overrides o WHERE o.user_id = u.id AND o.permission_id = p.id), EXISTS(SELECT 1 FROM access_role_permissions rp WHERE rp.role_id = u.role_id AND rp.permission_id = p.id)) FROM identity_users u JOIN access_permissions p ON p.resource = $2 AND p.action = $3 WHERE u.id = $1 AND u.enabled"
    ).bind(user_id).bind(resource).bind(action).fetch_optional(pool).await.map(|result| result.unwrap_or(false))
}

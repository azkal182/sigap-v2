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

#[derive(Clone)]
pub struct PgOwnAccess {
    pub pool: PgPool,
}
impl super::application::OwnAccessRepository for PgOwnAccess {
    async fn denied(&self, request: Uuid) -> Result<(), ()> {
        sqlx::query("INSERT INTO access_admin_audit_events(id,request_id,action,outcome) VALUES($1,$2,'access.me','denied')").bind(Uuid::new_v4()).bind(request).execute(&self.pool).await.map(|_|()).map_err(|_|())
    }
    async fn own_access(
        &self,
        actor: Uuid,
        request: Uuid,
    ) -> Result<Option<serde_json::Value>, ()> {
        let mut tx = self.pool.begin().await.map_err(|_| ())?;
        let data=sqlx::query_scalar::<_,serde_json::Value>("SELECT json_build_object('allDormitories',u.all_dormitories,'permissions',COALESCE((SELECT json_agg(json_build_object('id',p.id,'resource',p.resource,'action',p.action) ORDER BY p.resource,p.action) FROM access_permissions p WHERE p.id IN (SELECT permission_id FROM access_effective_permissions(u.id))),'[]'::json),'groupScopes',COALESCE((SELECT json_agg(g.group_scope ORDER BY g.group_scope) FROM access_user_groups g WHERE g.user_id=u.id),'[]'::json),'dormitories',COALESCE((SELECT json_agg(json_build_object('id',d.id,'name',d.name,'groupScope',d.group_scope) ORDER BY d.name,d.id) FROM academic_dormitories d WHERE d.id IN (SELECT dormitory_id FROM access_effective_dormitories(u.id)) AND d.group_scope IN (SELECT group_scope FROM access_user_groups WHERE user_id=u.id)),'[]'::json)) FROM identity_users u WHERE u.id=$1 AND u.enabled")
            .bind(actor).fetch_optional(&mut *tx).await.map_err(|_|())?;
        let outcome = if data.is_some() { "success" } else { "denied" };
        sqlx::query("INSERT INTO access_admin_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,'access.me',$4)").bind(Uuid::new_v4()).bind(actor).bind(request).bind(outcome).execute(&mut *tx).await.map_err(|_|())?;
        tx.commit().await.map_err(|_| ())?;
        Ok(data)
    }
}

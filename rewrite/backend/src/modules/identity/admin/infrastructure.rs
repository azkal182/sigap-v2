use sqlx::PgPool;
use uuid::Uuid;

pub async fn audit_denied(
    pool: &PgPool,
    actor: Option<Uuid>,
    request: Uuid,
    action: &str,
) -> Result<(), sqlx::Error> {
    sqlx::query("INSERT INTO access_admin_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,$4,'denied')")
        .bind(Uuid::new_v4()).bind(actor).bind(request).bind(action).execute(pool).await?;
    Ok(())
}
pub async fn permitted(
    pool: &PgPool,
    actor: Uuid,
    target: Option<Uuid>,
    action: &str,
) -> Result<bool, sqlx::Error> {
    sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM access_effective_permissions($1) p JOIN access_permissions ap ON ap.id=p.permission_id WHERE ap.resource='user' AND ap.action=$2) AND ($3::uuid IS NULL OR access_is_user_within_authority($1,$3))")
        .bind(actor).bind(action).bind(target).fetch_one(pool).await
}
/// All V0a writers must acquire this lock before checking or changing access.
pub async fn reset(
    pool: &PgPool,
    actor: Uuid,
    target: Uuid,
    session_hash: &[u8],
    csrf_hash: &[u8],
    hash: &str,
    request: Uuid,
) -> Result<bool, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
        .execute(&mut *tx)
        .await?;
    sqlx::query("SELECT id FROM identity_users WHERE id IN ($1,$2) ORDER BY id FOR UPDATE")
        .bind(actor)
        .bind(target)
        .fetch_all(&mut *tx)
        .await?;
    lock_admin_session(&mut tx, actor, session_hash).await?;
    let valid: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM identity_sessions s JOIN identity_users u ON u.id=s.user_id WHERE s.user_id=$1 AND u.enabled AND s.token_hash=$3 AND s.csrf_hash=$4 AND s.revoked_at IS NULL AND s.expires_at>now()) AND EXISTS(SELECT 1 FROM access_effective_permissions($1) p JOIN access_permissions ap ON ap.id=p.permission_id WHERE ap.resource='user' AND ap.action='edit') AND access_is_user_within_authority($1,$2)")
        .bind(actor).bind(target).bind(session_hash).bind(csrf_hash).fetch_one(&mut *tx).await?;
    if !valid {
        tx.rollback().await?;
        return Ok(false);
    }
    sqlx::query("UPDATE identity_users SET password_hash=$2 WHERE id=$1")
        .bind(target)
        .bind(hash)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "UPDATE identity_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL",
    )
    .bind(target)
    .execute(&mut *tx)
    .await?;
    sqlx::query("INSERT INTO access_admin_audit_events(id,actor_id,request_id,action,target_id,outcome) VALUES ($1,$2,$3,'user.password_reset',$4,'success')")
        .bind(Uuid::new_v4()).bind(actor).bind(request).bind(target).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(true)
}
pub async fn list(
    pool: &PgPool,
    actor: Uuid,
    search: &str,
    limit: i64,
    offset: i64,
    request: Uuid,
) -> Result<(i64, serde_json::Value), sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    let row=sqlx::query_as::<_,(i64,serde_json::Value)>("WITH permitted AS (SELECT 1 FROM identity_users actor JOIN access_permissions p ON p.resource='user' AND p.action='view' WHERE actor.id=$1 AND actor.enabled AND p.id IN (SELECT permission_id FROM access_effective_permissions(actor.id))), visible AS (SELECT u.id,u.username,u.display_name,u.enabled,r.id role_id,r.name role_name FROM identity_users u LEFT JOIN identity_roles r ON r.id=u.role_id WHERE EXISTS(SELECT 1 FROM permitted) AND access_is_user_within_authority($1,u.id) AND ($2='' OR position(lower($2) in lower(u.display_name))>0 OR position(lower($2) in lower(u.username))>0)), selected AS (SELECT * FROM visible ORDER BY display_name,id LIMIT $3 OFFSET $4) SELECT (SELECT count(*) FROM visible), COALESCE((SELECT json_agg(json_build_object('id',id,'username',username,'name',display_name,'enabled',enabled,'role',CASE WHEN role_id IS NULL THEN NULL ELSE json_build_object('id',role_id,'name',role_name) END) ORDER BY display_name,id) FROM selected),'[]'::json)")
        .bind(actor).bind(search).bind(limit).bind(offset).fetch_one(&mut *tx).await?;
    sqlx::query("INSERT INTO access_admin_audit_events(id,actor_id,request_id,action,outcome) VALUES ($1,$2,$3,'user.list','success')").bind(Uuid::new_v4()).bind(actor).bind(request).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(row)
}

pub async fn update_user(
    pool: &PgPool,
    actor: Uuid,
    target: Uuid,
    session_hash: &[u8],
    csrf_hash: &[u8],
    changes: (Option<&str>, Option<&str>, Option<bool>),
    request: Uuid,
) -> Result<bool, sqlx::Error> {
    let (name, username, enabled) = changes;
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
        .execute(&mut *tx)
        .await?;
    sqlx::query("SELECT id FROM identity_users WHERE id IN ($1,$2) ORDER BY id FOR UPDATE")
        .bind(actor)
        .bind(target)
        .fetch_all(&mut *tx)
        .await?;
    lock_admin_session(&mut tx, actor, session_hash).await?;
    let valid:bool=sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM identity_sessions s JOIN identity_users u ON u.id=s.user_id WHERE s.user_id=$1 AND u.enabled AND s.token_hash=$3 AND s.csrf_hash=$4 AND s.revoked_at IS NULL AND s.expires_at>now()) AND (NOT $5::boolean OR EXISTS(SELECT 1 FROM access_effective_permissions($1) p JOIN access_permissions ap ON ap.id=p.permission_id WHERE ap.resource='user' AND ap.action='edit')) AND (NOT $6::boolean OR EXISTS(SELECT 1 FROM access_effective_permissions($1) p JOIN access_permissions ap ON ap.id=p.permission_id WHERE ap.resource='user' AND ap.action='delete')) AND access_is_user_within_authority($1,$2)")
        .bind(actor).bind(target).bind(session_hash).bind(csrf_hash).bind(name.is_some() || username.is_some() || enabled==Some(true)).bind(enabled==Some(false)).fetch_one(&mut *tx).await?;
    if !valid {
        tx.rollback().await?;
        return Ok(false);
    }
    sqlx::query("UPDATE identity_users SET display_name=COALESCE($2,display_name),username=COALESCE($3,username),enabled=COALESCE($4,enabled) WHERE id=$1")
        .bind(target).bind(name).bind(username).bind(enabled).execute(&mut *tx).await?;
    if enabled == Some(false) || username.is_some() {
        sqlx::query(
            "UPDATE identity_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL",
        )
        .bind(target)
        .execute(&mut *tx)
        .await?;
    }
    sqlx::query("INSERT INTO access_admin_audit_events(id,actor_id,request_id,action,target_id,details,outcome) VALUES($1,$2,$3,'user.update',$4,jsonb_build_object('nameChanged',$5::boolean,'usernameChanged',$6::boolean,'enabled',$7::boolean),'success')")
        .bind(Uuid::new_v4()).bind(actor).bind(request).bind(target).bind(name.is_some()).bind(username.is_some()).bind(enabled).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(true)
}

pub async fn detail(
    pool: &PgPool,
    actor: Uuid,
    target: Uuid,
    request: Uuid,
) -> Result<Option<serde_json::Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    let data=sqlx::query_scalar::<_,serde_json::Value>("SELECT json_build_object('id',u.id,'username',u.username,'name',u.display_name,'enabled',u.enabled,'role',CASE WHEN r.id IS NULL THEN NULL ELSE json_build_object('id',r.id,'name',r.name) END,'groupScopes',COALESCE((SELECT json_agg(g.group_scope ORDER BY g.group_scope) FROM access_user_groups g WHERE g.user_id=u.id),'[]'::json),'dormitoryIds',COALESCE((SELECT json_agg(d.dormitory_id ORDER BY d.dormitory_id) FROM access_effective_dormitories(u.id) d),'[]'::json),'permissionIds',COALESCE((SELECT json_agg(p.permission_id ORDER BY p.permission_id) FROM access_effective_permissions(u.id) p),'[]'::json),'allDormitories',u.all_dormitories,'scopeReview',COALESCE((SELECT json_agg(json_build_object('dormitoryId',v.dormitory_id,'reason',v.reason) ORDER BY v.dormitory_id) FROM access_scope_review v WHERE v.user_id=u.id AND v.resolved_at IS NULL AND v.dormitory_id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))),'[]'::json),'directDormitoryIds',COALESCE((SELECT json_agg(d.dormitory_id ORDER BY d.dormitory_id) FROM access_user_dormitories d WHERE d.user_id=u.id),'[]'::json),'permissionOverrides',COALESCE((SELECT json_agg(json_build_object('permissionId',o.permission_id,'allow',o.allow) ORDER BY o.permission_id) FROM access_user_overrides o WHERE o.user_id=u.id),'[]'::json),'teacherAssignment',(SELECT json_build_object('teacherId',t.id,'name',t.name,'active',t.active,'dormitories',COALESCE((SELECT json_agg(json_build_object('id',d.id,'name',d.name,'groupScope',d.group_scope) ORDER BY d.name,d.id) FROM academic_teacher_dormitories td JOIN academic_dormitories d ON d.id=td.dormitory_id WHERE td.teacher_id=t.id AND d.id IN (SELECT dormitory_id FROM access_manageable_dormitories($1))),'[]'::json),'outOfScopeDormitoryCount',(SELECT count(*)::int FROM academic_teacher_dormitories td WHERE td.teacher_id=t.id AND td.dormitory_id NOT IN (SELECT dormitory_id FROM access_manageable_dormitories($1)))) FROM academic_teachers t WHERE t.user_id=u.id LIMIT 1)) FROM identity_users u LEFT JOIN identity_roles r ON r.id=u.role_id WHERE u.id=$2 AND access_is_user_within_authority($1,u.id) AND EXISTS(SELECT 1 FROM identity_users a WHERE a.id=$1 AND a.enabled) AND EXISTS(SELECT 1 FROM access_effective_permissions($1) p JOIN access_permissions ap ON ap.id=p.permission_id WHERE ap.resource='user' AND ap.action='view')")
        .bind(actor).bind(target).fetch_optional(&mut *tx).await?;
    let outcome = if data.is_some() { "success" } else { "denied" };
    // Never record a target ID on a hidden or missing object.
    sqlx::query("INSERT INTO access_admin_audit_events(id,actor_id,request_id,action,target_id,outcome) VALUES($1,$2,$3,'user.detail',$4,$5)")
        .bind(Uuid::new_v4()).bind(actor).bind(request).bind(data.as_ref().map(|_|target)).bind(outcome).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(data)
}

#[derive(Clone)]
pub struct PgRepository {
    pub pool: PgPool,
}
impl super::application::Repository for PgRepository {
    async fn role_detail(
        &self,
        actor: Uuid,
        role_id: Uuid,
        request: Uuid,
    ) -> Result<(bool, Option<serde_json::Value>), ()> {
        role_detail(&self.pool, actor, role_id, request)
            .await
            .map_err(|_| ())
    }
    async fn delete_role(&self, c: super::application::DeleteRoleCommand<'_>) -> Result<bool, ()> {
        delete_role(&self.pool, c).await.map_err(|_| ())
    }
    async fn save_role(
        &self,
        c: super::application::RoleCommand<'_>,
    ) -> Result<bool, super::application::RepoFailure> {
        save_role(&self.pool, c).await.map_err(map_db_error)
    }
    async fn catalog(
        &self,
        actor: Uuid,
        kind: &str,
        request: Uuid,
    ) -> Result<Option<serde_json::Value>, ()> {
        catalog(&self.pool, actor, kind, request)
            .await
            .map_err(|_| ())
    }
    async fn set_access(&self, c: super::application::SetAccessCommand<'_>) -> Result<bool, ()> {
        set_access(&self.pool, c).await.map_err(|_| ())
    }
    async fn create_user(
        &self,
        c: super::application::CreateCommand<'_>,
    ) -> Result<bool, super::application::RepoFailure> {
        create_user(&self.pool, c).await.map_err(map_db_error)
    }
    async fn audit_denied(
        &self,
        actor: Option<Uuid>,
        request: Uuid,
        action: &str,
    ) -> Result<(), ()> {
        audit_denied(&self.pool, actor, request, action)
            .await
            .map_err(|_| ())
    }
    async fn find_session(&self, hash: &[u8]) -> Result<Option<super::application::Session>, ()> {
        super::super::infrastructure::find_session(&self.pool, hash)
            .await
            .map(|value| {
                value.map(|s| super::application::Session {
                    user_id: s.user_id,
                    csrf_hash: s.csrf_hash,
                })
            })
            .map_err(|_| ())
    }
    async fn take_attempt(&self, key: &[u8]) -> Result<i32, ()> {
        super::super::infrastructure::take_attempt(&self.pool, key)
            .await
            .map_err(|_| ())
    }
    async fn permitted(&self, actor: Uuid, target: Option<Uuid>, action: &str) -> Result<bool, ()> {
        permitted(&self.pool, actor, target, action)
            .await
            .map_err(|_| ())
    }
    async fn reset(&self, c: super::application::ResetCommand<'_>) -> Result<bool, ()> {
        reset(
            &self.pool,
            c.actor,
            c.target,
            c.session_hash,
            c.csrf_hash,
            c.hash,
            c.request,
        )
        .await
        .map_err(|_| ())
    }
    async fn update_user(
        &self,
        c: super::application::UpdateCommand<'_>,
    ) -> Result<bool, super::application::RepoFailure> {
        update_user(
            &self.pool,
            c.actor,
            c.target,
            c.session_hash,
            c.csrf_hash,
            c.changes,
            c.request,
        )
        .await
        .map_err(map_db_error)
    }
    async fn list(
        &self,
        actor: Uuid,
        search: &str,
        limit: i64,
        offset: i64,
        request: Uuid,
    ) -> Result<(i64, serde_json::Value), ()> {
        list(&self.pool, actor, search, limit, offset, request)
            .await
            .map_err(|_| ())
    }
    async fn detail(
        &self,
        actor: Uuid,
        target: Uuid,
        request: Uuid,
    ) -> Result<Option<serde_json::Value>, ()> {
        detail(&self.pool, actor, target, request)
            .await
            .map_err(|_| ())
    }
}

async fn create_user(
    pool: &PgPool,
    c: super::application::CreateCommand<'_>,
) -> Result<bool, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
        .execute(&mut *tx)
        .await?;
    sqlx::query("SELECT id FROM identity_users WHERE id=$1 FOR UPDATE")
        .bind(c.actor)
        .fetch_optional(&mut *tx)
        .await?;
    lock_admin_session(&mut tx, c.actor, c.session_hash).await?;
    let override_ids: Vec<Uuid> = c.overrides.iter().map(|o| o.permission_id).collect();
    let valid:bool=sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM identity_sessions s JOIN identity_users u ON u.id=s.user_id WHERE s.user_id=$1 AND u.enabled AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>now()) AND EXISTS(SELECT 1 FROM access_effective_permissions($1) p JOIN access_permissions ap ON ap.id=p.permission_id WHERE ap.resource='user' AND ap.action='add') AND EXISTS(SELECT 1 FROM identity_roles WHERE id=$4) AND NOT EXISTS ((SELECT permission_id FROM access_role_permissions WHERE role_id=$4 UNION SELECT unnest($5::uuid[])) EXCEPT SELECT permission_id FROM access_effective_permissions($1)) AND NOT EXISTS (SELECT unnest($6::uuid[]) EXCEPT SELECT dormitory_id FROM access_manageable_dormitories($1)) AND NOT EXISTS (SELECT 1 FROM academic_dormitories d WHERE d.id=ANY($6::uuid[]) AND NOT (d.group_scope=ANY($7::text[]))) AND NOT EXISTS (SELECT unnest($7::text[]) EXCEPT SELECT group_scope FROM access_user_groups WHERE user_id=$1) AND (NOT $8 OR (cardinality($7::text[])=2 AND EXISTS(SELECT 1 FROM identity_users WHERE id=$1 AND all_dormitories)))")
        .bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).bind(c.role_id).bind(&override_ids).bind(c.dormitories).bind(c.groups).bind(c.all_dormitories).fetch_one(&mut *tx).await?;
    if !valid {
        tx.rollback().await?;
        return Ok(false);
    }
    sqlx::query("INSERT INTO identity_users(id,username,display_name,password_hash,role_id,enabled,all_dormitories) VALUES($1,$2,$3,$4,$5,$6,$7)").bind(c.id).bind(c.username).bind(c.name).bind(c.password_hash).bind(c.role_id).bind(c.enabled).bind(c.all_dormitories).execute(&mut *tx).await?;
    for group in c.groups {
        sqlx::query("INSERT INTO access_user_groups(user_id,group_scope) VALUES($1,$2)")
            .bind(c.id)
            .bind(group)
            .execute(&mut *tx)
            .await?;
    }
    for dorm in c.dormitories {
        sqlx::query("INSERT INTO access_user_dormitories(user_id,dormitory_id) VALUES($1,$2)")
            .bind(c.id)
            .bind(dorm)
            .execute(&mut *tx)
            .await?;
    }
    for override_ in c.overrides {
        sqlx::query(
            "INSERT INTO access_user_overrides(user_id,permission_id,allow) VALUES($1,$2,$3)",
        )
        .bind(c.id)
        .bind(override_.permission_id)
        .bind(override_.allow)
        .execute(&mut *tx)
        .await?;
    }
    let within: bool = sqlx::query_scalar("SELECT access_is_user_within_authority($1,$2)")
        .bind(c.actor)
        .bind(c.id)
        .fetch_one(&mut *tx)
        .await?;
    if !within {
        tx.rollback().await?;
        return Ok(false);
    }
    let after = user_access_snapshot(&mut tx, c.id).await?;
    sqlx::query("INSERT INTO access_admin_audit_events(id,actor_id,request_id,action,target_id,details,outcome) VALUES($1,$2,$3,'user.create',$4,jsonb_build_object('after',$5::jsonb,'enabled',$6::boolean),'success')").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(c.id).bind(after).bind(c.enabled).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(true)
}

async fn set_access(
    pool: &PgPool,
    c: super::application::SetAccessCommand<'_>,
) -> Result<bool, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
        .execute(&mut *tx)
        .await?;
    sqlx::query("SELECT id FROM identity_users WHERE id IN ($1,$2) ORDER BY id FOR UPDATE")
        .bind(c.actor)
        .bind(c.target)
        .fetch_all(&mut *tx)
        .await?;
    lock_admin_session(&mut tx, c.actor, c.session_hash).await?;
    let override_ids: Vec<Uuid> = c.overrides.iter().map(|o| o.permission_id).collect();
    let valid:bool=sqlx::query_scalar("SELECT $1 <> $2 AND EXISTS (SELECT 1 FROM identity_sessions s JOIN identity_users u ON u.id=s.user_id WHERE s.user_id=$1 AND u.enabled AND s.token_hash=$3 AND s.csrf_hash=$4 AND s.revoked_at IS NULL AND s.expires_at>now()) AND EXISTS(SELECT 1 FROM access_effective_permissions($1) p JOIN access_permissions ap ON ap.id=p.permission_id WHERE ap.resource='user' AND ap.action='edit') AND access_is_user_within_authority($1,$2) AND EXISTS(SELECT 1 FROM identity_roles WHERE id=$5) AND NOT EXISTS ((SELECT permission_id FROM access_role_permissions WHERE role_id=$5 UNION SELECT unnest($6::uuid[])) EXCEPT SELECT permission_id FROM access_effective_permissions($1)) AND NOT EXISTS (SELECT unnest($7::uuid[]) EXCEPT SELECT dormitory_id FROM access_manageable_dormitories($1)) AND NOT EXISTS (SELECT 1 FROM academic_dormitories d WHERE d.id=ANY($7::uuid[]) AND NOT (d.group_scope=ANY($8::text[]))) AND NOT EXISTS (SELECT unnest($8::text[]) EXCEPT SELECT group_scope FROM access_user_groups WHERE user_id=$1) AND (NOT COALESCE($9::boolean,(SELECT all_dormitories FROM identity_users WHERE id=$2)) OR (cardinality($8::text[])=2 AND EXISTS(SELECT 1 FROM identity_users WHERE id=$1 AND all_dormitories)))")
        .bind(c.actor).bind(c.target).bind(c.session_hash).bind(c.csrf_hash).bind(c.role_id).bind(&override_ids).bind(c.dormitories).bind(c.groups).bind(c.all_dormitories).fetch_one(&mut *tx).await?;
    if !valid {
        tx.rollback().await?;
        return Ok(false);
    }
    let before = user_access_snapshot(&mut tx, c.target).await?;
    sqlx::query("UPDATE identity_users SET role_id=$2,all_dormitories=COALESCE($3,all_dormitories) WHERE id=$1")
        .bind(c.target)
        .bind(c.role_id)
        .bind(c.all_dormitories)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM access_user_groups WHERE user_id=$1")
        .bind(c.target)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM access_user_dormitories WHERE user_id=$1")
        .bind(c.target)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM access_user_overrides WHERE user_id=$1")
        .bind(c.target)
        .execute(&mut *tx)
        .await?;
    for group in c.groups {
        sqlx::query("INSERT INTO access_user_groups(user_id,group_scope) VALUES($1,$2)")
            .bind(c.target)
            .bind(group)
            .execute(&mut *tx)
            .await?;
    }
    for dorm in c.dormitories {
        sqlx::query("INSERT INTO access_user_dormitories(user_id,dormitory_id) VALUES($1,$2)")
            .bind(c.target)
            .bind(dorm)
            .execute(&mut *tx)
            .await?;
    }
    for override_ in c.overrides {
        sqlx::query(
            "INSERT INTO access_user_overrides(user_id,permission_id,allow) VALUES($1,$2,$3)",
        )
        .bind(c.target)
        .bind(override_.permission_id)
        .bind(override_.allow)
        .execute(&mut *tx)
        .await?;
    }
    // An explicit assignment resolves the corresponding retained migration exception.
    sqlx::query(
        "UPDATE access_scope_review SET resolved_at=now(),resolved_by=$3 WHERE user_id=$1 AND (dormitory_id=ANY($2::uuid[]) OR $4::boolean) AND resolved_at IS NULL",
    )
    .bind(c.target)
    .bind(c.dormitories)
    .bind(c.actor)
    .bind(c.all_dormitories == Some(true))
    .execute(&mut *tx)
    .await?;
    let within: bool = sqlx::query_scalar("SELECT access_is_user_within_authority($1,$2)")
        .bind(c.actor)
        .bind(c.target)
        .fetch_one(&mut *tx)
        .await?;
    if !within {
        tx.rollback().await?;
        return Ok(false);
    }
    sqlx::query(
        "UPDATE identity_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL",
    )
    .bind(c.target)
    .execute(&mut *tx)
    .await?;
    let after = user_access_snapshot(&mut tx, c.target).await?;
    sqlx::query("INSERT INTO access_admin_audit_events(id,actor_id,request_id,action,target_id,details,outcome) VALUES($1,$2,$3,'user.access',$4,jsonb_build_object('before',$5::jsonb,'after',$6::jsonb),'success')").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(c.target).bind(before).bind(after).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(true)
}

async fn catalog(
    pool: &PgPool,
    actor: Uuid,
    kind: &str,
    request: Uuid,
) -> Result<Option<serde_json::Value>, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u JOIN access_permissions p ON (p.resource,p.action) IN (('user','add'),('user','edit'),('role','view'),('role','add'),('role','edit')) WHERE u.id=$1 AND u.enabled AND p.id IN (SELECT permission_id FROM access_effective_permissions(u.id)))").bind(actor).fetch_one(&mut *tx).await?;
    if !allowed {
        tx.rollback().await?;
        return Ok(None);
    }
    let data:serde_json::Value=match kind {
        "roles"=>sqlx::query_scalar("SELECT COALESCE(json_agg(json_build_object('id',r.id,'name',r.name) ORDER BY r.name,r.id),'[]'::json) FROM identity_roles r WHERE NOT EXISTS (SELECT permission_id FROM access_role_permissions WHERE role_id=r.id EXCEPT SELECT permission_id FROM access_effective_permissions($1)) ").bind(actor).fetch_one(&mut *tx).await?,
        "permissions"=>sqlx::query_scalar("SELECT COALESCE(json_agg(json_build_object('id',p.id,'resource',p.resource,'action',p.action) ORDER BY p.resource,p.action),'[]'::json) FROM access_permissions p WHERE p.id IN (SELECT permission_id FROM access_effective_permissions($1))").bind(actor).fetch_one(&mut *tx).await?,
        "dormitories"=>sqlx::query_scalar("SELECT COALESCE(json_agg(json_build_object('id',d.id,'name',d.name,'groupScope',d.group_scope) ORDER BY d.name,d.id),'[]'::json) FROM academic_dormitories d WHERE d.id IN (SELECT dormitory_id FROM access_effective_dormitories($1)) AND d.group_scope IN (SELECT group_scope FROM access_user_groups WHERE user_id=$1)").bind(actor).fetch_one(&mut *tx).await?,
        _=>return Ok(None),
    };
    let action = match kind {
        "roles" => "role.list",
        "permissions" => "permission.list",
        _ => "dormitory.list",
    };
    sqlx::query("INSERT INTO access_admin_audit_events(id,actor_id,request_id,action,outcome) VALUES($1,$2,$3,$4,'success')").bind(Uuid::new_v4()).bind(actor).bind(request).bind(action).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(Some(data))
}

async fn save_role(
    pool: &PgPool,
    c: super::application::RoleCommand<'_>,
) -> Result<bool, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
        .execute(&mut *tx)
        .await?;
    sqlx::query("SELECT id FROM identity_users WHERE id=$1 OR role_id=$2 ORDER BY id FOR UPDATE")
        .bind(c.actor)
        .bind(c.id)
        .fetch_all(&mut *tx)
        .await?;
    lock_admin_session(&mut tx, c.actor, c.session_hash).await?;
    let required = if c.create { "add" } else { "edit" };
    let valid:bool=sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM identity_sessions s JOIN identity_users u ON u.id=s.user_id WHERE s.user_id=$1 AND u.enabled AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>now()) AND EXISTS(SELECT 1 FROM access_effective_permissions($1) p JOIN access_permissions ap ON ap.id=p.permission_id WHERE ap.resource='role' AND ap.action=$4) AND NOT EXISTS (SELECT unnest($6::uuid[]) EXCEPT SELECT permission_id FROM access_effective_permissions($1)) AND NOT EXISTS (SELECT unnest($7::uuid[]) EXCEPT SELECT dormitory_id FROM access_manageable_dormitories($1)) AND ($8 OR (EXISTS(SELECT 1 FROM identity_roles WHERE id=$5 AND legacy_can_edit IS DISTINCT FROM false) AND NOT EXISTS(SELECT 1 FROM identity_users WHERE id=$1 AND role_id=$5) AND NOT EXISTS(SELECT permission_id FROM access_role_permissions WHERE role_id=$5 EXCEPT SELECT permission_id FROM access_effective_permissions($1)) AND NOT EXISTS(SELECT dormitory_id FROM access_role_dormitories WHERE role_id=$5 EXCEPT SELECT dormitory_id FROM access_manageable_dormitories($1)) AND NOT EXISTS(SELECT 1 FROM identity_users u WHERE u.role_id=$5 AND NOT access_is_user_within_authority($1,u.id))))")
        .bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).bind(required).bind(c.id).bind(c.permissions).bind(c.dormitories).bind(c.create).fetch_one(&mut *tx).await?;
    if !valid {
        tx.rollback().await?;
        return Ok(false);
    }
    let before = if c.create {
        None
    } else {
        Some(role_access_snapshot(&mut tx, c.id).await?)
    };
    let name_changed = if c.create {
        true
    } else {
        sqlx::query_scalar::<_, bool>(
            "SELECT name IS DISTINCT FROM $2 FROM identity_roles WHERE id=$1",
        )
        .bind(c.id)
        .bind(c.name)
        .fetch_one(&mut *tx)
        .await?
    };
    if c.create {
        sqlx::query("INSERT INTO identity_roles(id,name) VALUES($1,$2)")
            .bind(c.id)
            .bind(c.name)
            .execute(&mut *tx)
            .await?;
    } else {
        sqlx::query("UPDATE identity_roles SET name=$2 WHERE id=$1")
            .bind(c.id)
            .bind(c.name)
            .execute(&mut *tx)
            .await?;
        sqlx::query("DELETE FROM access_role_permissions WHERE role_id=$1")
            .bind(c.id)
            .execute(&mut *tx)
            .await?;
        sqlx::query("DELETE FROM access_role_dormitories WHERE role_id=$1")
            .bind(c.id)
            .execute(&mut *tx)
            .await?;
    }
    for permission in c.permissions {
        sqlx::query("INSERT INTO access_role_permissions(role_id,permission_id) VALUES($1,$2)")
            .bind(c.id)
            .bind(permission)
            .execute(&mut *tx)
            .await?;
    }
    for dormitory in c.dormitories {
        sqlx::query("INSERT INTO access_role_dormitories(role_id,dormitory_id) VALUES($1,$2)")
            .bind(c.id)
            .bind(dormitory)
            .execute(&mut *tx)
            .await?;
    }
    let valid_after:bool=sqlx::query_scalar("SELECT NOT EXISTS(SELECT 1 FROM identity_users u WHERE u.role_id=$2 AND NOT access_is_user_within_authority($1,u.id))").bind(c.actor).bind(c.id).fetch_one(&mut *tx).await?;
    if !valid_after {
        tx.rollback().await?;
        return Ok(false);
    }
    if !c.create {
        sqlx::query("UPDATE identity_sessions SET revoked_at=now() WHERE revoked_at IS NULL AND user_id IN (SELECT id FROM identity_users WHERE role_id=$1)").bind(c.id).execute(&mut *tx).await?;
    }
    let action = if c.create {
        "role.create"
    } else {
        "role.update"
    };
    let after = role_access_snapshot(&mut tx, c.id).await?;
    sqlx::query("INSERT INTO access_admin_audit_events(id,actor_id,request_id,action,target_id,details,outcome) VALUES($1,$2,$3,$4,$5,jsonb_build_object('before',$6::jsonb,'after',$7::jsonb,'nameChanged',$8::boolean),'success')").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(action).bind(c.id).bind(before).bind(after).bind(name_changed).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(true)
}

async fn delete_role(
    pool: &PgPool,
    c: super::application::DeleteRoleCommand<'_>,
) -> Result<bool, sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SELECT pg_advisory_xact_lock(hashtextextended('sigap-access-admin-v1',0))")
        .execute(&mut *tx)
        .await?;
    sqlx::query("SELECT id FROM identity_users WHERE id=$1 OR role_id=$2 ORDER BY id FOR UPDATE")
        .bind(c.actor)
        .bind(c.role_id)
        .fetch_all(&mut *tx)
        .await?;
    lock_admin_session(&mut tx, c.actor, c.session_hash).await?;
    let valid:bool=sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM identity_sessions s JOIN identity_users u ON u.id=s.user_id WHERE s.user_id=$1 AND u.enabled AND s.token_hash=$2 AND s.csrf_hash=$3 AND s.revoked_at IS NULL AND s.expires_at>now()) AND EXISTS(SELECT 1 FROM access_effective_permissions($1) p JOIN access_permissions ap ON ap.id=p.permission_id WHERE ap.resource='role' AND ap.action='delete') AND EXISTS(SELECT 1 FROM identity_roles WHERE id=$4 AND legacy_can_edit IS DISTINCT FROM false) AND NOT EXISTS(SELECT 1 FROM identity_users WHERE role_id=$4) AND NOT EXISTS(SELECT permission_id FROM access_role_permissions WHERE role_id=$4 EXCEPT SELECT permission_id FROM access_effective_permissions($1)) AND NOT EXISTS(SELECT dormitory_id FROM access_role_dormitories WHERE role_id=$4 EXCEPT SELECT dormitory_id FROM access_manageable_dormitories($1))").bind(c.actor).bind(c.session_hash).bind(c.csrf_hash).bind(c.role_id).fetch_one(&mut *tx).await?;
    if !valid {
        tx.rollback().await?;
        return Ok(false);
    }
    let before = role_access_snapshot(&mut tx, c.role_id).await?;
    sqlx::query("DELETE FROM access_role_permissions WHERE role_id=$1")
        .bind(c.role_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM access_role_dormitories WHERE role_id=$1")
        .bind(c.role_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM identity_roles WHERE id=$1")
        .bind(c.role_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO access_admin_audit_events(id,actor_id,request_id,action,target_id,details,outcome) VALUES($1,$2,$3,'role.delete',$4,jsonb_build_object('before',$5::jsonb),'success')").bind(Uuid::new_v4()).bind(c.actor).bind(c.request).bind(c.role_id).bind(before).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(true)
}

async fn role_detail(
    pool: &PgPool,
    actor: Uuid,
    role_id: Uuid,
    request: Uuid,
) -> Result<(bool, Option<serde_json::Value>), sqlx::Error> {
    let mut tx = pool.begin().await?;
    sqlx::query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
        .execute(&mut *tx)
        .await?;
    let allowed:bool=sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM identity_users u JOIN access_permissions p ON (p.resource,p.action) IN (('user','add'),('user','edit'),('role','view'),('role','add'),('role','edit')) WHERE u.id=$1 AND u.enabled AND p.id IN (SELECT permission_id FROM access_effective_permissions(u.id)))").bind(actor).fetch_one(&mut *tx).await?;
    let data = if allowed {
        sqlx::query_scalar::<_,serde_json::Value>("SELECT json_build_object('id',r.id,'name',r.name,'editable',r.legacy_can_edit IS DISTINCT FROM false,'permissionIds',COALESCE((SELECT json_agg(rp.permission_id ORDER BY rp.permission_id) FROM access_role_permissions rp WHERE rp.role_id=r.id),'[]'::json),'dormitoryIds',COALESCE((SELECT json_agg(rd.dormitory_id ORDER BY rd.dormitory_id) FROM access_role_dormitories rd WHERE rd.role_id=r.id),'[]'::json)) FROM identity_roles r WHERE r.id=$2 AND NOT EXISTS(SELECT permission_id FROM access_role_permissions WHERE role_id=r.id EXCEPT SELECT permission_id FROM access_effective_permissions($1)) AND NOT EXISTS(SELECT dormitory_id FROM access_role_dormitories WHERE role_id=r.id EXCEPT SELECT dormitory_id FROM access_manageable_dormitories($1))").bind(actor).bind(role_id).fetch_optional(&mut *tx).await?
    } else {
        None
    };
    let outcome = if data.is_some() { "success" } else { "denied" };
    sqlx::query("INSERT INTO access_admin_audit_events(id,actor_id,request_id,action,target_id,outcome) VALUES($1,$2,$3,'role.detail',$4,$5)").bind(Uuid::new_v4()).bind(actor).bind(request).bind(data.as_ref().map(|_|role_id)).bind(outcome).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok((allowed, data))
}

fn map_db_error(error: sqlx::Error) -> super::application::RepoFailure {
    if let sqlx::Error::Database(db) = &error
        && (db.code().as_deref() == Some("23505")
            || db.message() == "Username collision requires reconciliation")
    {
        return super::application::RepoFailure::Conflict;
    }
    super::application::RepoFailure::Unavailable
}

async fn user_access_snapshot(
    conn: &mut sqlx::PgConnection,
    user: Uuid,
) -> Result<serde_json::Value, sqlx::Error> {
    sqlx::query_scalar("SELECT jsonb_build_object('roleId',u.role_id,'allDormitories',u.all_dormitories,'groups',COALESCE((SELECT jsonb_agg(g.group_scope ORDER BY g.group_scope) FROM access_user_groups g WHERE g.user_id=u.id),'[]'::jsonb),'dormitoryIds',COALESCE((SELECT jsonb_agg(d.dormitory_id ORDER BY d.dormitory_id) FROM access_user_dormitories d WHERE d.user_id=u.id),'[]'::jsonb),'overrides',COALESCE((SELECT jsonb_agg(jsonb_build_object('permissionId',o.permission_id,'allow',o.allow) ORDER BY o.permission_id) FROM access_user_overrides o WHERE o.user_id=u.id),'[]'::jsonb)) FROM identity_users u WHERE u.id=$1").bind(user).fetch_one(conn).await
}
async fn role_access_snapshot(
    conn: &mut sqlx::PgConnection,
    role: Uuid,
) -> Result<serde_json::Value, sqlx::Error> {
    sqlx::query_scalar("SELECT jsonb_build_object('permissionIds',COALESCE((SELECT jsonb_agg(p.permission_id ORDER BY p.permission_id) FROM access_role_permissions p WHERE p.role_id=$1),'[]'::jsonb),'dormitoryIds',COALESCE((SELECT jsonb_agg(d.dormitory_id ORDER BY d.dormitory_id) FROM access_role_dormitories d WHERE d.role_id=$1),'[]'::jsonb))").bind(role).fetch_one(conn).await
}

// Coordinate with A0 logout/password-change, which revoke sessions directly.
async fn lock_admin_session(
    conn: &mut sqlx::PgConnection,
    actor: Uuid,
    hash: &[u8],
) -> Result<(), sqlx::Error> {
    sqlx::query("SELECT id FROM identity_sessions WHERE user_id=$1 AND token_hash=$2 FOR UPDATE")
        .bind(actor)
        .bind(hash)
        .fetch_optional(conn)
        .await?;
    Ok(())
}

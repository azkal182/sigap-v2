use super::super::application as crypto;
use std::sync::{Arc, OnceLock};
use subtle::ConstantTimeEq;
use tokio::sync::Semaphore;
use uuid::Uuid;
pub struct Session {
    pub user_id: Uuid,
    pub csrf_hash: Vec<u8>,
}
pub struct ResetCommand<'a> {
    pub actor: Uuid,
    pub target: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub hash: &'a str,
    pub request: Uuid,
}
pub struct UpdateCommand<'a> {
    pub actor: Uuid,
    pub target: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub changes: (Option<&'a str>, Option<&'a str>, Option<bool>),
    pub request: Uuid,
}
#[derive(Clone)]
pub struct PermissionOverride {
    pub permission_id: Uuid,
    pub allow: bool,
}
pub struct CreateCommand<'a> {
    pub actor: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub id: Uuid,
    pub username: &'a str,
    pub name: &'a str,
    pub password_hash: &'a str,
    pub role_id: Uuid,
    pub groups: &'a [String],
    pub all_dormitories: bool,
    pub dormitories: &'a [Uuid],
    pub overrides: &'a [PermissionOverride],
    pub enabled: bool,
    pub request: Uuid,
}
pub struct SetAccessCommand<'a> {
    pub actor: Uuid,
    pub target: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub role_id: Uuid,
    pub groups: &'a [String],
    pub all_dormitories: Option<bool>,
    pub dormitories: &'a [Uuid],
    pub overrides: &'a [PermissionOverride],
    pub request: Uuid,
}
pub struct RoleCommand<'a> {
    pub actor: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub id: Uuid,
    pub name: &'a str,
    pub permissions: &'a [Uuid],
    pub dormitories: &'a [Uuid],
    pub create: bool,
    pub request: Uuid,
}
pub struct DeleteRoleCommand<'a> {
    pub actor: Uuid,
    pub role_id: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub request: Uuid,
}
pub enum RepoFailure {
    Conflict,
    Unavailable,
}
pub trait Repository {
    async fn role_detail(
        &self,
        actor: Uuid,
        role_id: Uuid,
        request: Uuid,
    ) -> Result<(bool, Option<serde_json::Value>), ()>;
    async fn delete_role(&self, command: DeleteRoleCommand<'_>) -> Result<bool, ()>;
    async fn save_role(&self, command: RoleCommand<'_>) -> Result<bool, RepoFailure>;
    async fn catalog(
        &self,
        actor: Uuid,
        kind: &str,
        request: Uuid,
    ) -> Result<Option<serde_json::Value>, ()>;
    async fn set_access(&self, command: SetAccessCommand<'_>) -> Result<bool, ()>;
    async fn create_user(&self, command: CreateCommand<'_>) -> Result<bool, RepoFailure>;
    async fn audit_denied(
        &self,
        actor: Option<Uuid>,
        request: Uuid,
        action: &str,
    ) -> Result<(), ()>;
    async fn find_session(&self, hash: &[u8]) -> Result<Option<Session>, ()>;
    async fn take_attempt(&self, key: &[u8]) -> Result<i32, ()>;
    async fn permitted(&self, actor: Uuid, target: Option<Uuid>, action: &str) -> Result<bool, ()>;
    async fn reset(&self, command: ResetCommand<'_>) -> Result<bool, ()>;
    async fn update_user(&self, command: UpdateCommand<'_>) -> Result<bool, RepoFailure>;
    async fn list(
        &self,
        actor: Uuid,
        search: &str,
        limit: i64,
        offset: i64,
        request: Uuid,
    ) -> Result<(i64, serde_json::Value), ()>;
    async fn detail(
        &self,
        actor: Uuid,
        target: Uuid,
        request: Uuid,
    ) -> Result<Option<serde_json::Value>, ()>;
}
static HASH_SLOTS: OnceLock<Arc<Semaphore>> = OnceLock::new();
#[derive(Debug)]
pub enum Failure {
    Unauthenticated,
    Forbidden,
    InvalidQuery,
    InvalidRequest,
    NotFound,
    Conflict,
    InvalidPassword,
    RateLimited,
    Unavailable,
}
async fn deny(
    repo: &impl Repository,
    actor: Option<Uuid>,
    request: Uuid,
    action: &str,
    reason: Failure,
) -> Failure {
    if repo.audit_denied(actor, request, action).await.is_err() {
        Failure::Unavailable
    } else {
        reason
    }
}
async fn session(
    repo: &impl Repository,
    token: Option<&str>,
    request: Uuid,
    action: &str,
) -> Result<Session, Failure> {
    let Some(token) = token.filter(|v| crypto::valid_secret(v)) else {
        return Err(deny(repo, None, request, action, Failure::Unauthenticated).await);
    };
    match repo.find_session(&crypto::digest(token)).await {
        Ok(Some(session)) => Ok(session),
        Ok(None) => Err(deny(repo, None, request, action, Failure::Unauthenticated).await),
        Err(_) => Err(Failure::Unavailable),
    }
}
pub struct ResetInput<'a> {
    pub token: Option<&'a str>,
    pub csrf: &'a str,
    pub origin_valid: bool,
    pub target: Uuid,
    pub password: String,
    pub request: Uuid,
}
pub async fn reset_password(repo: &impl Repository, input: ResetInput<'_>) -> Result<(), Failure> {
    let action = "user.password_reset";
    let actor = session(repo, input.token, input.request, action).await?;
    if !input.origin_valid
        || !crypto::valid_secret(input.csrf)
        || !bool::from(
            crypto::digest(input.csrf)
                .as_slice()
                .ct_eq(&actor.csrf_hash),
        )
    {
        return Err(deny(
            repo,
            Some(actor.user_id),
            input.request,
            action,
            Failure::Forbidden,
        )
        .await);
    }
    if !(8..=72).contains(&input.password.len()) {
        return Err(Failure::InvalidPassword);
    }
    match repo
        .permitted(actor.user_id, Some(input.target), "edit")
        .await
    {
        Ok(true) => {}
        Ok(false) => {
            return Err(deny(
                repo,
                Some(actor.user_id),
                input.request,
                action,
                Failure::Forbidden,
            )
            .await);
        }
        Err(_) => return Err(Failure::Unavailable),
    }
    let key = crypto::digest(&format!("admin-password-reset:{}", actor.user_id));
    let attempts = repo
        .take_attempt(&key)
        .await
        .map_err(|_| Failure::Unavailable)?;
    if attempts > 10 {
        return Err(deny(
            repo,
            Some(actor.user_id),
            input.request,
            action,
            Failure::RateLimited,
        )
        .await);
    }
    let permit = HASH_SLOTS
        .get_or_init(|| Arc::new(Semaphore::new(4)))
        .clone()
        .try_acquire_owned()
        .map_err(|_| Failure::Unavailable)?;
    let hash = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        bcrypt::non_truncating_hash(input.password, 12)
    })
    .await
    .map_err(|_| Failure::Unavailable)?
    .map_err(|_| Failure::Unavailable)?;
    let token_hash = crypto::digest(input.token.unwrap_or(""));
    match repo
        .reset(ResetCommand {
            actor: actor.user_id,
            target: input.target,
            session_hash: &token_hash,
            csrf_hash: &crypto::digest(input.csrf),
            hash: &hash,
            request: input.request,
        })
        .await
    {
        Ok(true) => Ok(()),
        Ok(false) => Err(deny(
            repo,
            Some(actor.user_id),
            input.request,
            action,
            Failure::Forbidden,
        )
        .await),
        Err(_) => Err(Failure::Unavailable),
    }
}
pub struct ListInput<'a> {
    pub token: Option<&'a str>,
    pub page: i64,
    pub limit: i64,
    pub search: &'a str,
    pub request: Uuid,
}
pub async fn list_users(
    repo: &impl Repository,
    input: ListInput<'_>,
) -> Result<(i64, serde_json::Value), Failure> {
    let actor = session(repo, input.token, input.request, "user.list").await?;
    match repo.permitted(actor.user_id, None, "view").await {
        Ok(true) => {}
        Ok(false) => {
            return Err(deny(
                repo,
                Some(actor.user_id),
                input.request,
                "user.list",
                Failure::Forbidden,
            )
            .await);
        }
        Err(_) => return Err(Failure::Unavailable),
    }
    if input.page < 1 || !(1..=100).contains(&input.limit) || input.search.len() > 100 {
        return Err(Failure::InvalidQuery);
    }
    let offset = (input.page - 1)
        .checked_mul(input.limit)
        .ok_or(Failure::InvalidQuery)?;
    repo.list(
        actor.user_id,
        input.search,
        input.limit,
        offset,
        input.request,
    )
    .await
    .map_err(|_| Failure::Unavailable)
}

pub struct UpdateInput<'a> {
    pub token: Option<&'a str>,
    pub csrf: &'a str,
    pub origin_valid: bool,
    pub target: Uuid,
    pub name: Option<String>,
    pub username: Option<String>,
    pub enabled: Option<bool>,
    pub request: Uuid,
}
pub async fn update_user(repo: &impl Repository, input: UpdateInput<'_>) -> Result<(), Failure> {
    let action = "user.update";
    let actor = session(repo, input.token, input.request, action).await?;
    if !input.origin_valid
        || !crypto::valid_secret(input.csrf)
        || !bool::from(
            crypto::digest(input.csrf)
                .as_slice()
                .ct_eq(&actor.csrf_hash),
        )
    {
        return Err(deny(
            repo,
            Some(actor.user_id),
            input.request,
            action,
            Failure::Forbidden,
        )
        .await);
    }
    if input.name.is_none() && input.username.is_none() && input.enabled.is_none() {
        return Err(Failure::InvalidRequest);
    }
    if input
        .name
        .as_ref()
        .is_some_and(|name| name.trim().is_empty() || name.len() > 255)
    {
        return Err(Failure::InvalidRequest);
    }
    if input
        .username
        .as_ref()
        .is_some_and(|value| value.is_empty() || value.len() > 255 || value.trim() != value)
    {
        return Err(Failure::InvalidRequest);
    }
    let token_hash = crypto::digest(input.token.unwrap_or(""));
    match repo
        .update_user(UpdateCommand {
            actor: actor.user_id,
            target: input.target,
            session_hash: &token_hash,
            csrf_hash: &crypto::digest(input.csrf),
            changes: (
                input.name.as_deref(),
                input.username.as_deref(),
                input.enabled,
            ),
            request: input.request,
        })
        .await
    {
        Ok(true) => Ok(()),
        Ok(false) => Err(deny(
            repo,
            Some(actor.user_id),
            input.request,
            action,
            Failure::Forbidden,
        )
        .await),
        Err(RepoFailure::Conflict) => Err(deny(
            repo,
            Some(actor.user_id),
            input.request,
            action,
            Failure::Conflict,
        )
        .await),
        Err(RepoFailure::Unavailable) => Err(Failure::Unavailable),
    }
}

pub async fn user_detail(
    repo: &impl Repository,
    token: Option<&str>,
    target: Uuid,
    request: Uuid,
) -> Result<serde_json::Value, Failure> {
    let actor = session(repo, token, request, "user.detail").await?;
    match repo.permitted(actor.user_id, None, "view").await {
        Ok(true) => {}
        Ok(false) => {
            return Err(deny(
                repo,
                Some(actor.user_id),
                request,
                "user.detail",
                Failure::Forbidden,
            )
            .await);
        }
        Err(_) => return Err(Failure::Unavailable),
    }
    repo.detail(actor.user_id, target, request)
        .await
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::NotFound)
}

pub struct CreateInput<'a> {
    pub token: Option<&'a str>,
    pub csrf: &'a str,
    pub origin_valid: bool,
    pub username: String,
    pub name: String,
    pub password: String,
    pub role_id: Uuid,
    pub groups: Vec<String>,
    pub all_dormitories: bool,
    pub dormitories: Vec<Uuid>,
    pub overrides: Vec<PermissionOverride>,
    pub enabled: bool,
    pub request: Uuid,
}
pub async fn create_user(repo: &impl Repository, input: CreateInput<'_>) -> Result<Uuid, Failure> {
    let action = "user.create";
    let actor = session(repo, input.token, input.request, action).await?;
    if !input.origin_valid
        || !crypto::valid_secret(input.csrf)
        || !bool::from(
            crypto::digest(input.csrf)
                .as_slice()
                .ct_eq(&actor.csrf_hash),
        )
    {
        return Err(deny(
            repo,
            Some(actor.user_id),
            input.request,
            action,
            Failure::Forbidden,
        )
        .await);
    }
    if input.username.trim() != input.username
        || input.username.is_empty()
        || input.username.len() > 255
        || input.name.trim().is_empty()
        || input.name.len() > 255
        || input.groups.len() > 2
        || input.dormitories.len() > 100
        || input.overrides.len() > 100
        || input.groups.iter().any(|g| g != "PUTRA" && g != "PUTRI")
        || input
            .groups
            .iter()
            .collect::<std::collections::HashSet<_>>()
            .len()
            != input.groups.len()
        || input
            .dormitories
            .iter()
            .collect::<std::collections::HashSet<_>>()
            .len()
            != input.dormitories.len()
        || input
            .overrides
            .iter()
            .map(|o| o.permission_id)
            .collect::<std::collections::HashSet<_>>()
            .len()
            != input.overrides.len()
    {
        return Err(Failure::InvalidRequest);
    }
    if !(8..=72).contains(&input.password.len()) {
        return Err(Failure::InvalidPassword);
    }
    match repo.permitted(actor.user_id, None, "add").await {
        Ok(true) => {}
        Ok(false) => {
            return Err(deny(
                repo,
                Some(actor.user_id),
                input.request,
                action,
                Failure::Forbidden,
            )
            .await);
        }
        Err(_) => return Err(Failure::Unavailable),
    }
    let key = crypto::digest(&format!("admin-user-create:{}", actor.user_id));
    if repo
        .take_attempt(&key)
        .await
        .map_err(|_| Failure::Unavailable)?
        > 10
    {
        return Err(deny(
            repo,
            Some(actor.user_id),
            input.request,
            action,
            Failure::RateLimited,
        )
        .await);
    }
    let permit = HASH_SLOTS
        .get_or_init(|| Arc::new(Semaphore::new(4)))
        .clone()
        .try_acquire_owned()
        .map_err(|_| Failure::Unavailable)?;
    let hash = tokio::task::spawn_blocking(move || {
        let _permit = permit;
        bcrypt::non_truncating_hash(input.password, 12)
    })
    .await
    .map_err(|_| Failure::Unavailable)?
    .map_err(|_| Failure::Unavailable)?;
    let id = Uuid::new_v4();
    let token_hash = crypto::digest(input.token.unwrap_or(""));
    let csrf_hash = crypto::digest(input.csrf);
    let command = CreateCommand {
        actor: actor.user_id,
        session_hash: &token_hash,
        csrf_hash: &csrf_hash,
        id,
        username: &input.username,
        name: &input.name,
        password_hash: &hash,
        role_id: input.role_id,
        groups: &input.groups,
        dormitories: &input.dormitories,
        all_dormitories: input.all_dormitories,
        overrides: &input.overrides,
        enabled: input.enabled,
        request: input.request,
    };
    match repo.create_user(command).await {
        Ok(true) => Ok(id),
        Ok(false) => Err(deny(
            repo,
            Some(actor.user_id),
            input.request,
            action,
            Failure::Forbidden,
        )
        .await),
        Err(RepoFailure::Conflict) => Err(deny(
            repo,
            Some(actor.user_id),
            input.request,
            action,
            Failure::Conflict,
        )
        .await),
        Err(RepoFailure::Unavailable) => Err(Failure::Unavailable),
    }
}

pub struct SetAccessInput<'a> {
    pub token: Option<&'a str>,
    pub csrf: &'a str,
    pub origin_valid: bool,
    pub target: Uuid,
    pub role_id: Uuid,
    pub groups: Vec<String>,
    pub all_dormitories: Option<bool>,
    pub dormitories: Vec<Uuid>,
    pub overrides: Vec<PermissionOverride>,
    pub request: Uuid,
}
pub async fn set_access(repo: &impl Repository, input: SetAccessInput<'_>) -> Result<(), Failure> {
    let action = "user.access";
    let actor = session(repo, input.token, input.request, action).await?;
    if !input.origin_valid
        || !crypto::valid_secret(input.csrf)
        || !bool::from(
            crypto::digest(input.csrf)
                .as_slice()
                .ct_eq(&actor.csrf_hash),
        )
        || actor.user_id == input.target
    {
        return Err(deny(
            repo,
            Some(actor.user_id),
            input.request,
            action,
            Failure::Forbidden,
        )
        .await);
    }
    if input.groups.len() > 2
        || input.dormitories.len() > 100
        || input.overrides.len() > 100
        || input.groups.iter().any(|g| g != "PUTRA" && g != "PUTRI")
        || input
            .groups
            .iter()
            .collect::<std::collections::HashSet<_>>()
            .len()
            != input.groups.len()
        || input
            .dormitories
            .iter()
            .collect::<std::collections::HashSet<_>>()
            .len()
            != input.dormitories.len()
        || input
            .overrides
            .iter()
            .map(|o| o.permission_id)
            .collect::<std::collections::HashSet<_>>()
            .len()
            != input.overrides.len()
    {
        return Err(Failure::InvalidRequest);
    }
    let token_hash = crypto::digest(input.token.unwrap_or(""));
    let csrf_hash = crypto::digest(input.csrf);
    let command = SetAccessCommand {
        actor: actor.user_id,
        target: input.target,
        session_hash: &token_hash,
        csrf_hash: &csrf_hash,
        role_id: input.role_id,
        groups: &input.groups,
        dormitories: &input.dormitories,
        all_dormitories: input.all_dormitories,
        overrides: &input.overrides,
        request: input.request,
    };
    match repo.set_access(command).await {
        Ok(true) => Ok(()),
        Ok(false) => Err(deny(
            repo,
            Some(actor.user_id),
            input.request,
            action,
            Failure::Forbidden,
        )
        .await),
        Err(_) => Err(Failure::Unavailable),
    }
}

pub async fn catalog(
    repo: &impl Repository,
    token: Option<&str>,
    kind: &str,
    request: Uuid,
) -> Result<serde_json::Value, Failure> {
    let action = match kind {
        "roles" => "role.list",
        "permissions" => "permission.list",
        "dormitories" => "dormitory.list",
        _ => return Err(Failure::NotFound),
    };
    let actor = session(repo, token, request, action).await?;
    match repo.catalog(actor.user_id, kind, request).await {
        Ok(Some(data)) => Ok(data),
        Ok(None) => Err(deny(
            repo,
            Some(actor.user_id),
            request,
            action,
            Failure::Forbidden,
        )
        .await),
        Err(_) => Err(Failure::Unavailable),
    }
}

pub struct RoleInput<'a> {
    pub token: Option<&'a str>,
    pub csrf: &'a str,
    pub origin_valid: bool,
    pub role_id: Option<Uuid>,
    pub name: String,
    pub permissions: Vec<Uuid>,
    pub dormitories: Vec<Uuid>,
    pub request: Uuid,
}
pub async fn save_role(repo: &impl Repository, input: RoleInput<'_>) -> Result<Uuid, Failure> {
    let action = if input.role_id.is_some() {
        "role.update"
    } else {
        "role.create"
    };
    let actor = session(repo, input.token, input.request, action).await?;
    if !input.origin_valid
        || !crypto::valid_secret(input.csrf)
        || !bool::from(
            crypto::digest(input.csrf)
                .as_slice()
                .ct_eq(&actor.csrf_hash),
        )
    {
        return Err(deny(
            repo,
            Some(actor.user_id),
            input.request,
            action,
            Failure::Forbidden,
        )
        .await);
    }
    if input.name.trim().is_empty()
        || input.name.len() > 255
        || input.permissions.len() > 200
        || !input.dormitories.is_empty()
        || input
            .permissions
            .iter()
            .collect::<std::collections::HashSet<_>>()
            .len()
            != input.permissions.len()
        || input
            .dormitories
            .iter()
            .collect::<std::collections::HashSet<_>>()
            .len()
            != input.dormitories.len()
    {
        return Err(Failure::InvalidRequest);
    }
    let id = input.role_id.unwrap_or_else(Uuid::new_v4);
    let session_hash = crypto::digest(input.token.unwrap_or(""));
    let csrf_hash = crypto::digest(input.csrf);
    let c = RoleCommand {
        actor: actor.user_id,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        id,
        name: &input.name,
        permissions: &input.permissions,
        dormitories: &input.dormitories,
        create: input.role_id.is_none(),
        request: input.request,
    };
    match repo.save_role(c).await {
        Ok(true) => Ok(id),
        Ok(false) => Err(deny(
            repo,
            Some(actor.user_id),
            input.request,
            action,
            Failure::Forbidden,
        )
        .await),
        Err(RepoFailure::Conflict) => Err(deny(
            repo,
            Some(actor.user_id),
            input.request,
            action,
            Failure::Conflict,
        )
        .await),
        Err(RepoFailure::Unavailable) => Err(Failure::Unavailable),
    }
}

pub async fn delete_role(
    repo: &impl Repository,
    token: Option<&str>,
    csrf: &str,
    origin_valid: bool,
    role_id: Uuid,
    request: Uuid,
) -> Result<(), Failure> {
    let action = "role.delete";
    let actor = session(repo, token, request, action).await?;
    if !origin_valid
        || !crypto::valid_secret(csrf)
        || !bool::from(crypto::digest(csrf).as_slice().ct_eq(&actor.csrf_hash))
    {
        return Err(deny(
            repo,
            Some(actor.user_id),
            request,
            action,
            Failure::Forbidden,
        )
        .await);
    }
    let session_hash = crypto::digest(token.unwrap_or(""));
    let csrf_hash = crypto::digest(csrf);
    let c = DeleteRoleCommand {
        actor: actor.user_id,
        role_id,
        session_hash: &session_hash,
        csrf_hash: &csrf_hash,
        request,
    };
    match repo.delete_role(c).await {
        Ok(true) => Ok(()),
        Ok(false) => Err(deny(
            repo,
            Some(actor.user_id),
            request,
            action,
            Failure::Forbidden,
        )
        .await),
        Err(_) => Err(Failure::Unavailable),
    }
}

pub async fn role_detail(
    repo: &impl Repository,
    token: Option<&str>,
    role_id: Uuid,
    request: Uuid,
) -> Result<serde_json::Value, Failure> {
    let actor = session(repo, token, request, "role.detail").await?;
    match repo.role_detail(actor.user_id, role_id, request).await {
        Ok((false, _)) => Err(Failure::Forbidden),
        Ok((true, Some(value))) => Ok(value),
        Ok((true, None)) => Err(Failure::NotFound),
        Err(_) => Err(Failure::Unavailable),
    }
}

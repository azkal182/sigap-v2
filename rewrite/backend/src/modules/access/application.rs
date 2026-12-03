use uuid::Uuid;
pub trait OwnAccessRepository {
    async fn own_access(&self, actor: Uuid, request: Uuid)
    -> Result<Option<serde_json::Value>, ()>;
    async fn denied(&self, request: Uuid) -> Result<(), ()>;
}
pub enum Failure {
    Unauthenticated,
    Unavailable,
}
pub async fn get_own(
    repo: &impl OwnAccessRepository,
    actor: Option<Uuid>,
    request: Uuid,
) -> Result<serde_json::Value, Failure> {
    let Some(actor) = actor else {
        repo.denied(request)
            .await
            .map_err(|_| Failure::Unavailable)?;
        return Err(Failure::Unauthenticated);
    };
    repo.own_access(actor, request)
        .await
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::Unauthenticated)
}

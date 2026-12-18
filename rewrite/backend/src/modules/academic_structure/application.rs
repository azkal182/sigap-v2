use serde::Deserialize;
use serde_json::Value;
use uuid::Uuid;

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DormitoryListQuery {
    pub page: Option<i64>,
    pub limit: Option<i64>,
    pub search: Option<String>,
    pub group_scope: Option<String>,
}
pub struct ValidatedDormitoryQuery {
    pub page: i64,
    pub limit: i64,
    pub offset: i64,
    pub search: String,
    pub group_scope: Option<String>,
}
impl DormitoryListQuery {
    pub fn validate(self) -> Option<ValidatedDormitoryQuery> {
        let page = self.page.unwrap_or(1);
        let limit = self.limit.unwrap_or(25);
        let search = self.search.unwrap_or_default();
        if page < 1 || !(1..=100).contains(&limit) || search.len() > 100 {
            return None;
        }
        let group_scope = match self.group_scope.as_deref() {
            None => None,
            Some("PUTRA") => Some("PUTRA".to_owned()),
            Some("PUTRI") => Some("PUTRI".to_owned()),
            Some(_) => return None,
        };
        Some(ValidatedDormitoryQuery {
            page,
            limit,
            offset: (page - 1).checked_mul(limit)?,
            search,
            group_scope,
        })
    }
}

#[derive(Deserialize, Default)]
#[serde(deny_unknown_fields)]
pub struct ListQuery {
    pub page: Option<i64>,
    pub limit: Option<i64>,
    pub search: Option<String>,
}
pub struct ValidatedQuery {
    pub page: i64,
    pub limit: i64,
    pub offset: i64,
    pub search: String,
}
impl ListQuery {
    pub fn validate(self) -> Option<ValidatedQuery> {
        let page = self.page.unwrap_or(1);
        let limit = self.limit.unwrap_or(25);
        let search = self.search.unwrap_or_default();
        if page < 1 || !(1..=100).contains(&limit) || search.len() > 100 {
            return None;
        }
        Some(ValidatedQuery {
            page,
            limit,
            offset: (page - 1).checked_mul(limit)?,
            search,
        })
    }
}
pub trait Repository {
    async fn move_dormitory(&self, c: MoveDormitory<'_>) -> Result<TransferOutcome, ()>;
    async fn sks_reconciliation(
        &self,
        actor: Uuid,
        request: Uuid,
        q: &ValidatedQuery,
    ) -> Result<Option<(Vec<Value>, i64)>, ()>;
    async fn version_sks(&self, c: VersionSks<'_>) -> Result<VersionOutcome, ()>;
    async fn archive_sks(&self, c: ArchiveSks<'_>) -> Result<bool, ()>;
    async fn link_track(&self, c: LinkTrack<'_>) -> Result<TransferOutcome, ()>;
    async fn audit_denied(&self, actor: Uuid, request: Uuid, action: &str) -> Result<(), ()>;
    async fn create_sks(&self, c: CreateSks<'_>) -> Result<Option<Uuid>, ()>;
    async fn update_class(&self, c: UpdateClass<'_>) -> Result<ClassUpdateOutcome, ()>;
    async fn create_resource(&self, c: CreateResource<'_>) -> Result<CreateResourceOutcome, ()>;
    async fn update_shared(&self, c: UpdateShared<'_>) -> Result<bool, ()>;
    async fn dormitory_structure(
        &self,
        actor: Uuid,
        request: Uuid,
        id: Uuid,
    ) -> Result<Option<Value>, ()>;
    async fn available_tracks(
        &self,
        actor: Uuid,
        request: Uuid,
        dormitory: Uuid,
    ) -> Result<Option<Vec<Value>>, ()>;
    async fn transfer_students(&self, c: TransferStudents<'_>) -> Result<TransferOutcome, ()>;
    async fn update_dormitory(
        &self,
        c: UpdateDormitory<'_>,
    ) -> Result<DormitoryMutationOutcome, ()>;
    async fn dormitory_detail(
        &self,
        actor: Uuid,
        request: Uuid,
        id: Uuid,
    ) -> Result<Option<Value>, ()>;
    async fn create_dormitory(&self, c: CreateDormitory<'_>) -> Result<CreateDormitoryOutcome, ()>;
    async fn list_dormitories(
        &self,
        actor: Uuid,
        request: Uuid,
        q: &ValidatedDormitoryQuery,
    ) -> Result<Option<(Vec<Value>, i64)>, ()>;
    async fn audit_unauthenticated(&self, request: Uuid) -> Result<(), ()>;
}
pub enum Failure {
    NotFound,
    Unauthenticated,
    Forbidden,
    Unavailable,
}
pub async fn list(
    repo: &impl Repository,
    actor: Option<Uuid>,
    request: Uuid,
    q: &ValidatedDormitoryQuery,
) -> Result<(Vec<Value>, i64), Failure> {
    let Some(actor) = actor else {
        repo.audit_unauthenticated(request)
            .await
            .map_err(|_| Failure::Unavailable)?;
        return Err(Failure::Unauthenticated);
    };
    repo.list_dormitories(actor, request, q)
        .await
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::Forbidden)
}

pub struct CreateDormitory<'a> {
    pub actor: Uuid,
    pub request: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub name: &'a str,
    pub group: &'a str,
    pub level: i32,
}
pub enum CreateDormitoryOutcome {
    Created(Uuid),
    Forbidden,
    Conflict,
}
pub enum DormitoryMutationOutcome {
    Updated,
    Forbidden,
    Conflict,
}
pub enum DormitoryWriteFailure {
    Invalid,
    Forbidden,
    Conflict,
    Unavailable,
}
pub enum CreateFailure {
    Invalid,
    Forbidden,
    Unavailable,
}
pub async fn create(
    repo: &impl Repository,
    c: CreateDormitory<'_>,
) -> Result<Uuid, DormitoryWriteFailure> {
    let trimmed = c.name.trim();
    if trimmed.is_empty()
        || trimmed.len() > 255
        || !matches!(c.group, "PUTRA" | "PUTRI")
        || c.level < 1
    {
        return Err(DormitoryWriteFailure::Invalid);
    }
    match repo
        .create_dormitory(c)
        .await
        .map_err(|_| DormitoryWriteFailure::Unavailable)?
    {
        CreateDormitoryOutcome::Created(id) => Ok(id),
        CreateDormitoryOutcome::Forbidden => Err(DormitoryWriteFailure::Forbidden),
        CreateDormitoryOutcome::Conflict => Err(DormitoryWriteFailure::Conflict),
    }
}

/// Missing and out-of-scope objects are indistinguishable.
pub async fn detail(
    repo: &impl Repository,
    actor: Uuid,
    request: Uuid,
    id: Uuid,
) -> Result<Value, Failure> {
    repo.dormitory_detail(actor, request, id)
        .await
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::NotFound)
}

pub struct UpdateDormitory<'a> {
    pub actor: Uuid,
    pub request: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub id: Uuid,
    pub name: &'a str,
    pub level: i32,
}
pub async fn update(
    repo: &impl Repository,
    c: UpdateDormitory<'_>,
) -> Result<(), DormitoryWriteFailure> {
    let trimmed = c.name.trim();
    if trimmed.is_empty() || trimmed.len() > 255 || c.level < 1 {
        return Err(DormitoryWriteFailure::Invalid);
    }
    match repo
        .update_dormitory(c)
        .await
        .map_err(|_| DormitoryWriteFailure::Unavailable)?
    {
        DormitoryMutationOutcome::Updated => Ok(()),
        DormitoryMutationOutcome::Forbidden => Err(DormitoryWriteFailure::Forbidden),
        DormitoryMutationOutcome::Conflict => Err(DormitoryWriteFailure::Conflict),
    }
}

pub struct TransferStudents<'a> {
    pub promotion: bool,
    pub actor: Uuid,
    pub request: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub students: &'a [Uuid],
    pub target_class: Uuid,
    pub date: &'a str,
}
pub enum TransferOutcome {
    Updated,
    NotFound,
    Conflict,
}
pub enum TransferFailure {
    Invalid,
    NotFound,
    Conflict,
    Unavailable,
}
pub async fn transfer(
    repo: &impl Repository,
    c: TransferStudents<'_>,
) -> Result<(), TransferFailure> {
    let ids: std::collections::HashSet<_> = c.students.iter().collect();
    if c.students.is_empty()
        || c.students.len() > 100
        || ids.len() != c.students.len()
        || !crate::shared::time::valid_business_date(c.date)
    {
        return Err(TransferFailure::Invalid);
    }
    let (actor, request, action) = (
        c.actor,
        c.request,
        if c.promotion {
            "enrollment.promote"
        } else {
            "enrollment.transfer"
        },
    );
    match repo
        .transfer_students(c)
        .await
        .map_err(|_| TransferFailure::Unavailable)?
    {
        TransferOutcome::Updated => Ok(()),
        TransferOutcome::NotFound => {
            repo.audit_denied(actor, request, action)
                .await
                .map_err(|_| TransferFailure::Unavailable)?;
            Err(TransferFailure::NotFound)
        }
        TransferOutcome::Conflict => {
            repo.audit_denied(actor, request, action)
                .await
                .map_err(|_| TransferFailure::Unavailable)?;
            Err(TransferFailure::Conflict)
        }
    }
}

pub async fn structure(
    repo: &impl Repository,
    actor: Uuid,
    request: Uuid,
    id: Uuid,
) -> Result<Value, Failure> {
    repo.dormitory_structure(actor, request, id)
        .await
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::NotFound)
}

pub async fn available_tracks(
    repo: &impl Repository,
    actor: Uuid,
    request: Uuid,
    dormitory: Uuid,
) -> Result<Vec<Value>, Failure> {
    repo.available_tracks(actor, request, dormitory)
        .await
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::NotFound)
}

pub struct UpdateShared<'a> {
    pub actor: Uuid,
    pub request: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub id: Uuid,
    pub name: &'a str,
    pub target_days: Option<i32>,
    pub subject: bool,
}
pub async fn update_shared(
    repo: &impl Repository,
    c: UpdateShared<'_>,
) -> Result<(), CreateFailure> {
    if c.name.trim().is_empty() || c.name.len() > 255 || c.target_days.is_some_and(|v| v < 0) {
        return Err(CreateFailure::Invalid);
    }
    if repo
        .update_shared(c)
        .await
        .map_err(|_| CreateFailure::Unavailable)?
    {
        Ok(())
    } else {
        Err(CreateFailure::Forbidden)
    }
}

#[derive(Clone, Copy)]
pub enum ResourceKind {
    Track,
    Class,
    Subject,
}
pub struct CreateResource<'a> {
    pub actor: Uuid,
    pub request: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub parent: Uuid,
    pub name: &'a str,
    pub kind: ResourceKind,
    pub track: Option<Uuid>,
    pub level: Option<i32>,
    pub target_days: Option<i32>,
    pub teacher: Option<&'a str>,
    pub homeroom_teacher_id: Option<Uuid>,
}
pub enum CreateResourceOutcome {
    Created(Uuid),
    Forbidden,
    ConflictTeacherBusy,
}
pub enum CreateResourceFailure {
    Invalid,
    Forbidden,
    ConflictTeacherBusy,
    Unavailable,
}
pub async fn create_resource(
    repo: &impl Repository,
    c: CreateResource<'_>,
) -> Result<Uuid, CreateResourceFailure> {
    if c.name.trim().is_empty()
        || c.name.len() > 255
        || c.teacher.is_some_and(|v| v.len() > 255)
        || c.target_days.is_some_and(|v| v < 0)
        || c.level.is_some_and(|v| v < 1)
    {
        return Err(CreateResourceFailure::Invalid);
    }
    match c.kind {
        ResourceKind::Track
            if c.level.is_none() || c.target_days.is_none() || c.homeroom_teacher_id.is_some() =>
        {
            return Err(CreateResourceFailure::Invalid);
        }
        ResourceKind::Subject if c.homeroom_teacher_id.is_some() => {
            return Err(CreateResourceFailure::Invalid);
        }
        ResourceKind::Class if c.track.is_none() => return Err(CreateResourceFailure::Invalid),
        _ => {}
    }
    match repo
        .create_resource(c)
        .await
        .map_err(|_| CreateResourceFailure::Unavailable)?
    {
        CreateResourceOutcome::Created(id) => Ok(id),
        CreateResourceOutcome::Forbidden => Err(CreateResourceFailure::Forbidden),
        CreateResourceOutcome::ConflictTeacherBusy => {
            Err(CreateResourceFailure::ConflictTeacherBusy)
        }
    }
}

pub struct UpdateClass<'a> {
    pub actor: Uuid,
    pub request: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub id: Uuid,
    pub name: &'a str,
    pub teacher: Option<&'a str>,
    pub active: bool,
    pub homeroom_teacher_id: Option<Option<Uuid>>,
}
pub enum ClassUpdateOutcome {
    Updated,
    NotFound,
    ConflictActiveStudents,
    ConflictTeacherBusy,
}
pub enum ClassUpdateFailure {
    Invalid,
    NotFound,
    ConflictActiveStudents,
    ConflictTeacherBusy,
    Unavailable,
}
pub async fn update_class(
    repo: &impl Repository,
    c: UpdateClass<'_>,
) -> Result<(), ClassUpdateFailure> {
    if c.name.trim().is_empty()
        || c.name.len() > 255
        || c.teacher.is_some_and(|v| v.len() > 255)
        || (!c.active && matches!(c.homeroom_teacher_id, Some(Some(_))))
    {
        return Err(ClassUpdateFailure::Invalid);
    }
    let (actor, request) = (c.actor, c.request);
    match repo
        .update_class(c)
        .await
        .map_err(|_| ClassUpdateFailure::Unavailable)?
    {
        ClassUpdateOutcome::Updated => Ok(()),
        ClassUpdateOutcome::NotFound => {
            repo.audit_denied(actor, request, "class.update")
                .await
                .map_err(|_| ClassUpdateFailure::Unavailable)?;
            Err(ClassUpdateFailure::NotFound)
        }
        ClassUpdateOutcome::ConflictActiveStudents => {
            repo.audit_denied(actor, request, "class.update")
                .await
                .map_err(|_| ClassUpdateFailure::Unavailable)?;
            Err(ClassUpdateFailure::ConflictActiveStudents)
        }
        ClassUpdateOutcome::ConflictTeacherBusy => {
            repo.audit_denied(actor, request, "class.update")
                .await
                .map_err(|_| ClassUpdateFailure::Unavailable)?;
            Err(ClassUpdateFailure::ConflictTeacherBusy)
        }
    }
}

pub struct CreateSks<'a> {
    pub actor: Uuid,
    pub request: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub track: Uuid,
    pub name: &'a str,
    pub grade: i32,
    pub start: &'a str,
    pub end: Option<&'a str>,
}
pub async fn create_sks(repo: &impl Repository, c: CreateSks<'_>) -> Result<Uuid, CreateFailure> {
    if c.name.trim().len() < 3
        || c.name.len() > 255
        || !(0..=100).contains(&c.grade)
        || !crate::shared::time::valid_business_date(c.start)
        || c.end
            .is_some_and(|v| !crate::shared::time::valid_business_date(v) || v < c.start)
    {
        return Err(CreateFailure::Invalid);
    }
    repo.create_sks(c)
        .await
        .map_err(|_| CreateFailure::Unavailable)?
        .ok_or(CreateFailure::Forbidden)
}

pub struct LinkTrack<'a> {
    pub reorder: bool,
    pub actor: Uuid,
    pub request: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub dormitory: Uuid,
    pub track: Uuid,
    pub level: Option<i32>,
}
pub async fn link_track(repo: &impl Repository, c: LinkTrack<'_>) -> Result<(), TransferFailure> {
    if c.level.is_some_and(|v| v < 1) {
        return Err(TransferFailure::Invalid);
    }
    let (actor, request, action) = (
        c.actor,
        c.request,
        if c.reorder {
            "track.reorder"
        } else if c.level.is_some() {
            "track.attach"
        } else {
            "track.detach"
        },
    );
    match repo
        .link_track(c)
        .await
        .map_err(|_| TransferFailure::Unavailable)?
    {
        TransferOutcome::Updated => Ok(()),
        TransferOutcome::NotFound => {
            repo.audit_denied(actor, request, action)
                .await
                .map_err(|_| TransferFailure::Unavailable)?;
            Err(TransferFailure::NotFound)
        }
        TransferOutcome::Conflict => {
            repo.audit_denied(actor, request, action)
                .await
                .map_err(|_| TransferFailure::Unavailable)?;
            Err(TransferFailure::Conflict)
        }
    }
}

pub struct ArchiveSks<'a> {
    pub actor: Uuid,
    pub request: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub id: Uuid,
}
pub async fn archive_sks(repo: &impl Repository, c: ArchiveSks<'_>) -> Result<(), CreateFailure> {
    if repo
        .archive_sks(c)
        .await
        .map_err(|_| CreateFailure::Unavailable)?
    {
        Ok(())
    } else {
        Err(CreateFailure::Forbidden)
    }
}

pub struct VersionSks<'a> {
    pub actor: Uuid,
    pub request: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub id: Uuid,
    pub name: &'a str,
    pub grade: i32,
    pub start: &'a str,
}
pub enum VersionOutcome {
    Created(Uuid),
    NotFound,
    Conflict,
}
pub async fn version_sks(
    repo: &impl Repository,
    c: VersionSks<'_>,
) -> Result<Uuid, TransferFailure> {
    if c.name.trim().len() < 3
        || c.name.len() > 255
        || !(0..=100).contains(&c.grade)
        || !crate::shared::time::valid_business_date(c.start)
    {
        return Err(TransferFailure::Invalid);
    }
    let (actor, request) = (c.actor, c.request);
    match repo
        .version_sks(c)
        .await
        .map_err(|_| TransferFailure::Unavailable)?
    {
        VersionOutcome::Created(id) => Ok(id),
        VersionOutcome::NotFound => {
            repo.audit_denied(actor, request, "sks.version")
                .await
                .map_err(|_| TransferFailure::Unavailable)?;
            Err(TransferFailure::NotFound)
        }
        VersionOutcome::Conflict => {
            repo.audit_denied(actor, request, "sks.version")
                .await
                .map_err(|_| TransferFailure::Unavailable)?;
            Err(TransferFailure::Conflict)
        }
    }
}

pub async fn reconciliation(
    repo: &impl Repository,
    actor: Uuid,
    request: Uuid,
    q: &ValidatedQuery,
) -> Result<(Vec<Value>, i64), Failure> {
    repo.sks_reconciliation(actor, request, q)
        .await
        .map_err(|_| Failure::Unavailable)?
        .ok_or(Failure::Forbidden)
}

pub struct MoveDormitory<'a> {
    pub actor: Uuid,
    pub request: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub students: &'a [Uuid],
    pub target_dormitory: Uuid,
    pub date: &'a str,
}
pub async fn move_dormitory(
    repo: &impl Repository,
    c: MoveDormitory<'_>,
) -> Result<(), TransferFailure> {
    let ids: std::collections::HashSet<_> = c.students.iter().collect();
    if c.students.is_empty()
        || c.students.len() > 100
        || ids.len() != c.students.len()
        || !crate::shared::time::valid_business_date(c.date)
    {
        return Err(TransferFailure::Invalid);
    }
    let (actor, request) = (c.actor, c.request);
    match repo
        .move_dormitory(c)
        .await
        .map_err(|_| TransferFailure::Unavailable)?
    {
        TransferOutcome::Updated => Ok(()),
        TransferOutcome::NotFound => {
            repo.audit_denied(actor, request, "enrollment.move_dormitory")
                .await
                .map_err(|_| TransferFailure::Unavailable)?;
            Err(TransferFailure::NotFound)
        }
        TransferOutcome::Conflict => {
            repo.audit_denied(actor, request, "enrollment.move_dormitory")
                .await
                .map_err(|_| TransferFailure::Unavailable)?;
            Err(TransferFailure::Conflict)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dormitory_list_query_validates_group_scope() {
        let valid = DormitoryListQuery {
            page: Some(2),
            limit: Some(10),
            search: Some("mawa".to_owned()),
            group_scope: Some("PUTRA".to_owned()),
        }
        .validate()
        .expect("PUTRA should validate");
        assert_eq!(valid.offset, 10);
        assert_eq!(valid.group_scope.as_deref(), Some("PUTRA"));

        assert!(
            DormitoryListQuery {
                group_scope: Some("UNKNOWN".to_owned()),
                ..Default::default()
            }
            .validate()
            .is_none()
        );
        assert!(
            DormitoryListQuery {
                group_scope: Some(String::new()),
                ..Default::default()
            }
            .validate()
            .is_none()
        );
    }
}

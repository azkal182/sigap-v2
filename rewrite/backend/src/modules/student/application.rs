use serde::Deserialize;
use uuid::Uuid;

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ListQuery {
    pub page: Option<i64>,
    pub limit: Option<i64>,
    pub search: Option<String>,
    pub status: Option<String>,
    pub dormitory_id: Option<String>,
}
pub struct ValidatedQuery {
    pub page: i64,
    pub limit: i64,
    pub offset: i64,
    pub search: String,
    pub status: Option<String>,
    pub dormitory_id: Option<Uuid>,
}
impl ListQuery {
    pub fn validate(self) -> Option<ValidatedQuery> {
        let page = self.page.unwrap_or(1);
        let limit = self.limit.unwrap_or(25);
        if page < 1 || !(1..=100).contains(&limit) {
            return None;
        }
        let offset = (page - 1).checked_mul(limit)?;
        let search = self.search.unwrap_or_default();
        if search.len() > 100 {
            return None;
        }
        if self
            .status
            .as_deref()
            .is_some_and(|v| !matches!(v, "ACTIVE" | "INACTIVE" | "TRANSFERRED" | "GRADUATED"))
        {
            return None;
        }
        let dormitory_id = self
            .dormitory_id
            .map(|s| Uuid::parse_str(&s))
            .transpose()
            .ok()?;
        Some(ValidatedQuery {
            page,
            limit,
            offset,
            search,
            status: self.status,
            dormitory_id,
        })
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn pagination_is_bounded_and_overflow_safe() {
        assert_eq!(ListQuery::default().validate().unwrap().limit, 25);
        assert!(
            ListQuery {
                page: Some(0),
                ..Default::default()
            }
            .validate()
            .is_none()
        );
        assert!(
            ListQuery {
                page: Some(i64::MAX),
                limit: Some(100),
                ..Default::default()
            }
            .validate()
            .is_none()
        );
        assert!(
            ListQuery {
                limit: Some(101),
                ..Default::default()
            }
            .validate()
            .is_none()
        );
    }
}

#[derive(Deserialize, Default)]
#[serde(deny_unknown_fields)]
pub struct HistoryQuery {
    pub page: Option<i64>,
    pub limit: Option<i64>,
}
impl HistoryQuery {
    pub fn validate(self) -> Option<ValidatedQuery> {
        ListQuery {
            page: self.page,
            limit: self.limit,
            ..Default::default()
        }
        .validate()
    }
}

pub struct CreateStudent<'a> {
    pub actor: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub member_id: &'a str,
    pub nis: &'a str,
    pub name: &'a str,
    pub group: &'a str,
    pub dormitory_id: Uuid,
    pub request: Uuid,
}

pub use crate::shared::time::valid_business_date;

pub struct ExitStudent<'a> {
    pub actor: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub student: Uuid,
    pub exit_type: &'a str,
    pub exit_date: &'a str,
    pub reason: Option<&'a str>,
    pub notes: Option<&'a str>,
    pub request: Uuid,
}
pub enum MutationOutcome {
    Updated,
    NotFound,
    Conflict,
}

pub struct ReactivateStudent<'a> {
    pub assign: bool,
    pub actor: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub student: Uuid,
    pub date: &'a str,
    pub dormitory: Uuid,
    pub class_id: Uuid,
    pub notes: Option<&'a str>,
    pub request: Uuid,
}

pub struct RefreshIdentity<'a> {
    pub actor: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub student: Uuid,
    pub member_id: &'a str,
    pub nis: &'a str,
    pub name: &'a str,
    pub group: &'a str,
    pub request: Uuid,
}

pub struct UpdateExternalMember<'a> {
    pub actor: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub student: Uuid,
    pub member_id: Option<&'a str>,
    pub request: Uuid,
}

/// Domain-facing persistence port. Implementations enforce scope and atomic writes.
#[derive(Debug)]
pub enum RepositoryError {
    Conflict,
    Unavailable,
}
pub trait Repository {
    async fn permitted(&self, actor: Uuid, action: &str) -> Result<bool, RepositoryError>;
    async fn audit(
        &self,
        actor: Option<Uuid>,
        request: Uuid,
        action: &str,
        outcome: &str,
    ) -> Result<(), RepositoryError>;
    async fn list(
        &self,
        actor: Uuid,
        q: &ValidatedQuery,
    ) -> Result<(Vec<serde_json::Value>, i64), RepositoryError>;
    async fn detail(
        &self,
        actor: Uuid,
        student: Uuid,
    ) -> Result<Option<serde_json::Value>, RepositoryError>;
    async fn history(
        &self,
        actor: Uuid,
        student: Uuid,
        q: &ValidatedQuery,
    ) -> Result<(Vec<serde_json::Value>, i64), RepositoryError>;
    async fn attendance_history(
        &self,
        actor: Uuid,
        student: Uuid,
        q: &ValidatedQuery,
    ) -> Result<(Vec<serde_json::Value>, i64), RepositoryError>;
    async fn member_search_groups(
        &self,
        actor: Uuid,
        session: &[u8],
        csrf: &[u8],
        request: Uuid,
    ) -> Result<Option<Vec<String>>, RepositoryError>;
    async fn create_student(&self, c: CreateStudent<'_>) -> Result<Option<Uuid>, RepositoryError>;
    async fn exit_student(&self, c: ExitStudent<'_>) -> Result<MutationOutcome, RepositoryError>;
    async fn reactivate_student(
        &self,
        c: ReactivateStudent<'_>,
    ) -> Result<MutationOutcome, RepositoryError>;
    async fn placement_options(
        &self,
        actor: Uuid,
    ) -> Result<Option<serde_json::Value>, RepositoryError>;
    async fn identity_for_edit(
        &self,
        actor: Uuid,
        student: Uuid,
    ) -> Result<Option<(Option<String>, String)>, RepositoryError>;
    async fn refresh_identity(
        &self,
        c: RefreshIdentity<'_>,
    ) -> Result<MutationOutcome, RepositoryError>;
    async fn update_external_member(
        &self,
        c: UpdateExternalMember<'_>,
    ) -> Result<MutationOutcome, RepositoryError>;
}

#[derive(Debug)]
pub enum ReadFailure {
    Unauthenticated,
    NotFound,
    Forbidden,
    Unavailable,
}
/// Read use cases own the outcome audit; callers do not select audit outcomes.
pub async fn list_students(
    repo: &impl Repository,
    actor: Uuid,
    request: Uuid,
    q: &ValidatedQuery,
) -> Result<(Vec<serde_json::Value>, i64), ReadFailure> {
    let page = repo
        .list(actor, q)
        .await
        .map_err(|_| ReadFailure::Unavailable)?;
    repo.audit(Some(actor), request, "student.list", "allowed")
        .await
        .map_err(|_| ReadFailure::Unavailable)?;
    Ok(page)
}
pub async fn student_detail(
    repo: &impl Repository,
    actor: Uuid,
    request: Uuid,
    student: Uuid,
) -> Result<serde_json::Value, ReadFailure> {
    let value = repo
        .detail(actor, student)
        .await
        .map_err(|_| ReadFailure::Unavailable)?;
    repo.audit(
        Some(actor),
        request,
        "student.detail",
        if value.is_some() { "allowed" } else { "denied" },
    )
    .await
    .map_err(|_| ReadFailure::Unavailable)?;
    value.ok_or(ReadFailure::NotFound)
}
pub async fn student_history(
    repo: &impl Repository,
    actor: Uuid,
    request: Uuid,
    student: Uuid,
    q: &ValidatedQuery,
) -> Result<(Vec<serde_json::Value>, i64), ReadFailure> {
    if repo
        .detail(actor, student)
        .await
        .map_err(|_| ReadFailure::Unavailable)?
        .is_none()
    {
        repo.audit(Some(actor), request, "student.history", "denied")
            .await
            .map_err(|_| ReadFailure::Unavailable)?;
        return Err(ReadFailure::NotFound);
    }
    let page = repo
        .history(actor, student, q)
        .await
        .map_err(|_| ReadFailure::Unavailable)?;
    repo.audit(Some(actor), request, "student.history", "allowed")
        .await
        .map_err(|_| ReadFailure::Unavailable)?;
    Ok(page)
}
pub async fn student_attendance_history(
    repo: &impl Repository,
    actor: Uuid,
    request: Uuid,
    student: Uuid,
    q: &ValidatedQuery,
) -> Result<(Vec<serde_json::Value>, i64), ReadFailure> {
    if repo
        .detail(actor, student)
        .await
        .map_err(|_| ReadFailure::Unavailable)?
        .is_none()
    {
        repo.audit(Some(actor), request, "student.attendance_history", "denied")
            .await
            .map_err(|_| ReadFailure::Unavailable)?;
        return Err(ReadFailure::NotFound);
    }
    let page = repo
        .attendance_history(actor, student, q)
        .await
        .map_err(|_| ReadFailure::Unavailable)?;
    repo.audit(
        Some(actor),
        request,
        "student.attendance_history",
        "allowed",
    )
    .await
    .map_err(|_| ReadFailure::Unavailable)?;
    Ok(page)
}
pub async fn placement_choices(
    repo: &impl Repository,
    actor: Uuid,
    request: Uuid,
) -> Result<serde_json::Value, ReadFailure> {
    let options = repo
        .placement_options(actor)
        .await
        .map_err(|_| ReadFailure::Unavailable)?;
    repo.audit(
        Some(actor),
        request,
        "student.options",
        if options.is_some() {
            "allowed"
        } else {
            "denied"
        },
    )
    .await
    .map_err(|_| ReadFailure::Unavailable)?;
    options.ok_or(ReadFailure::Forbidden)
}

#[derive(Debug)]
pub enum WriteFailure {
    Invalid,
    NotFound,
    Conflict,
    Unavailable,
}
async fn mutation_result(
    repo: &impl Repository,
    actor: Uuid,
    request: Uuid,
    action: &str,
    result: Result<MutationOutcome, RepositoryError>,
) -> Result<(), WriteFailure> {
    match result {
        Ok(MutationOutcome::Updated) => Ok(()),
        Ok(MutationOutcome::NotFound) => {
            repo.audit(Some(actor), request, action, "denied")
                .await
                .map_err(|_| WriteFailure::Unavailable)?;
            Err(WriteFailure::NotFound)
        }
        Ok(MutationOutcome::Conflict) | Err(RepositoryError::Conflict) => {
            Err(WriteFailure::Conflict)
        }
        Err(RepositoryError::Unavailable) => Err(WriteFailure::Unavailable),
    }
}
pub async fn exit(repo: &impl Repository, c: ExitStudent<'_>) -> Result<(), WriteFailure> {
    if !matches!(
        c.exit_type,
        "GRADUATED" | "RESIGNED" | "EXPELLED" | "TRANSFERRED"
    ) || !valid_business_date(c.exit_date)
        || (c.exit_type != "GRADUATED" && c.reason.is_none())
        || c.reason.is_some_and(|v| v.len() > 500)
        || c.notes.is_some_and(|v| v.len() > 2000)
    {
        return Err(WriteFailure::Invalid);
    }
    let (actor, request) = (c.actor, c.request);
    mutation_result(
        repo,
        actor,
        request,
        "student.exit",
        repo.exit_student(c).await,
    )
    .await
}
pub async fn place(repo: &impl Repository, c: ReactivateStudent<'_>) -> Result<(), WriteFailure> {
    if !valid_business_date(c.date) || c.notes.is_some_and(|v| v.len() > 2000) {
        return Err(WriteFailure::Invalid);
    }
    let (actor, request, action) = (
        c.actor,
        c.request,
        if c.assign {
            "student.assign"
        } else {
            "student.reactivate"
        },
    );
    mutation_result(
        repo,
        actor,
        request,
        action,
        repo.reactivate_student(c).await,
    )
    .await
}

pub async fn update_external_member(
    repo: &impl Repository,
    c: UpdateExternalMember<'_>,
) -> Result<(), WriteFailure> {
    if c.member_id
        .is_some_and(|v| v.is_empty() || v.len() > 255 || v.chars().any(char::is_control))
    {
        return Err(WriteFailure::Invalid);
    }
    let (actor, request) = (c.actor, c.request);
    mutation_result(
        repo,
        actor,
        request,
        "student.update_external_member",
        repo.update_external_member(c).await,
    )
    .await
}

#[derive(Deserialize)]
pub struct Member {
    pub id_anggota: String,
    pub nis_santri: Option<String>,
    pub nama: String,
    pub kelamin: Option<String>,
}

impl Member {
    pub fn group(&self) -> Option<&'static str> {
        match self
            .kelamin
            .as_deref()
            .unwrap_or("")
            .trim()
            .to_lowercase()
            .as_str()
        {
            "laki-laki" => Some("PUTRA"),
            "perempuan" => Some("PUTRI"),
            _ => None,
        }
    }
    pub fn valid(&self) -> bool {
        !self.id_anggota.trim().is_empty()
            && self.id_anggota.len() <= 255
            && !self.nama.trim().is_empty()
            && self.nama.len() <= 255
            && self.nis_santri.as_ref().is_none_or(|s| s.len() <= 255)
    }
}

/// External identity directory port, separated from the database transaction.
pub trait MemberDirectory {
    async fn search(&self, query: &str) -> Result<Vec<Member>, ()>;
}
#[derive(Debug)]
pub enum IdentityFailure {
    Invalid,
    NotFound,
    Conflict,
    Forbidden,
    Unavailable,
}
fn identity_match<'a>(
    members: &'a [Member],
    member_id: &str,
) -> Result<&'a Member, IdentityFailure> {
    let mut matches = members.iter().filter(|m| m.id_anggota.trim() == member_id);
    let member = matches.next().ok_or(IdentityFailure::NotFound)?;
    if matches.next().is_some() || !member.valid() || member.group().is_none() {
        return Err(IdentityFailure::Conflict);
    }
    Ok(member)
}
pub struct IdentityActor<'a> {
    pub actor: Uuid,
    pub session: &'a [u8],
    pub csrf: &'a [u8],
    pub request: Uuid,
}
pub async fn search_members(
    repo: &impl Repository,
    source: Option<&impl MemberDirectory>,
    ctx: IdentityActor<'_>,
    query: &str,
) -> Result<Vec<serde_json::Value>, IdentityFailure> {
    let query = query.trim();
    if query.chars().count() < 2 || query.len() > 100 {
        return Err(IdentityFailure::Invalid);
    }
    let source = source.ok_or(IdentityFailure::Unavailable)?;
    let members = source
        .search(query)
        .await
        .map_err(|_| IdentityFailure::Unavailable)?;
    let groups = repo
        .member_search_groups(ctx.actor, ctx.session, ctx.csrf, ctx.request)
        .await
        .map_err(|_| IdentityFailure::Unavailable)?
        .ok_or(IdentityFailure::Forbidden)?;
    Ok(members.into_iter().filter(|m|m.valid() && m.group().is_some_and(|g|groups.iter().any(|v|v==g))).take(100).map(|m|serde_json::json!({"memberId":m.id_anggota.trim(),"nis":m.nis_santri.as_deref().map(str::trim).filter(|s|!s.is_empty()),"name":m.nama.trim(),"groupScope":m.group()})).collect())
}
pub async fn create(
    repo: &impl Repository,
    source: Option<&impl MemberDirectory>,
    ctx: IdentityActor<'_>,
    member_id: &str,
    dormitory: Uuid,
) -> Result<Uuid, IdentityFailure> {
    let member_id = member_id.trim();
    if member_id.chars().count() < 2 || member_id.len() > 100 {
        return Err(IdentityFailure::Invalid);
    }
    let source = source.ok_or(IdentityFailure::Unavailable)?;
    let members = source
        .search(member_id)
        .await
        .map_err(|_| IdentityFailure::Unavailable)?;
    let m = identity_match(&members, member_id)?;
    let nis = m
        .nis_santri
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .unwrap_or(member_id);
    let command = CreateStudent {
        actor: ctx.actor,
        session_hash: ctx.session,
        csrf_hash: ctx.csrf,
        member_id,
        nis,
        name: m.nama.trim(),
        group: m.group().unwrap_or(""),
        dormitory_id: dormitory,
        request: ctx.request,
    };
    match repo.create_student(command).await {
        Ok(Some(id)) => Ok(id),
        Ok(None) => {
            repo.audit(Some(ctx.actor), ctx.request, "student.create", "denied")
                .await
                .map_err(|_| IdentityFailure::Unavailable)?;
            Err(IdentityFailure::NotFound)
        }
        Err(RepositoryError::Conflict) => Err(IdentityFailure::Conflict),
        Err(RepositoryError::Unavailable) => Err(IdentityFailure::Unavailable),
    }
}
pub async fn refresh(
    repo: &impl Repository,
    source: Option<&impl MemberDirectory>,
    ctx: IdentityActor<'_>,
    student: Uuid,
) -> Result<(), IdentityFailure> {
    let (member_id, group) = match repo
        .identity_for_edit(ctx.actor, student)
        .await
        .map_err(|_| IdentityFailure::Unavailable)?
    {
        Some((Some(m), g)) if !m.trim().is_empty() => (m, g),
        Some(_) => return Err(IdentityFailure::Conflict),
        None => return Err(IdentityFailure::NotFound),
    };
    let source = source.ok_or(IdentityFailure::Unavailable)?;
    let members = source
        .search(&member_id)
        .await
        .map_err(|_| IdentityFailure::Unavailable)?;
    let m = identity_match(&members, &member_id)?;
    if m.group() != Some(group.as_str()) {
        return Err(IdentityFailure::Conflict);
    }
    let nis = m
        .nis_santri
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(&member_id);
    let c = RefreshIdentity {
        actor: ctx.actor,
        session_hash: ctx.session,
        csrf_hash: ctx.csrf,
        student,
        member_id: &member_id,
        nis,
        name: m.nama.trim(),
        group: &group,
        request: ctx.request,
    };
    match repo.refresh_identity(c).await {
        Ok(MutationOutcome::Updated) => Ok(()),
        Ok(MutationOutcome::NotFound) => Err(IdentityFailure::NotFound),
        Ok(MutationOutcome::Conflict) | Err(RepositoryError::Conflict) => {
            Err(IdentityFailure::Conflict)
        }
        Err(RepositoryError::Unavailable) => Err(IdentityFailure::Unavailable),
    }
}

/// Authorize an authenticated actor and record denials without leaking scope details.
pub async fn authorize(
    repo: &impl Repository,
    actor: Option<Uuid>,
    request: Uuid,
    permission: &str,
    action: &str,
) -> Result<(), ReadFailure> {
    let Some(actor) = actor else {
        repo.audit(None, request, action, "denied")
            .await
            .map_err(|_| ReadFailure::Unavailable)?;
        return Err(ReadFailure::Unauthenticated);
    };
    if repo
        .permitted(actor, permission)
        .await
        .map_err(|_| ReadFailure::Unavailable)?
    {
        return Ok(());
    }
    repo.audit(Some(actor), request, action, "denied")
        .await
        .map_err(|_| ReadFailure::Unavailable)?;
    Err(ReadFailure::Forbidden)
}

#[cfg(test)]
mod business_tests {
    use super::*;
    fn member(id: &str, gender: Option<&str>) -> Member {
        Member {
            id_anggota: id.into(),
            nis_santri: None,
            nama: "Synthetic".into(),
            kelamin: gender.map(str::to_owned),
        }
    }
    #[test]
    fn identity_requires_unambiguous_known_group() {
        let one = vec![member("abc", Some("Laki-laki"))];
        assert_eq!(identity_match(&one, "abc").unwrap().group(), Some("PUTRA"));
        let duplicates = vec![
            member("abc", Some("Laki-laki")),
            member("abc", Some("Laki-laki")),
        ];
        assert!(matches!(
            identity_match(&duplicates, "abc"),
            Err(IdentityFailure::Conflict)
        ));
        let unknown = vec![member("abc", None)];
        assert!(matches!(
            identity_match(&unknown, "abc"),
            Err(IdentityFailure::Conflict)
        ));
        assert!(matches!(
            identity_match(&one, "missing"),
            Err(IdentityFailure::NotFound)
        ));
    }
    #[test]
    fn business_date_rejects_impossible_or_noncanonical_values() {
        assert!(valid_business_date("2024-02-29"));
        assert!(!valid_business_date("2025-02-29"));
        assert!(!valid_business_date("2024-2-29"));
    }
}

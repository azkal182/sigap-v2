use serde::Deserialize;
use serde_json::Value;
use uuid::Uuid;

#[derive(Deserialize, Default)]
#[serde(deny_unknown_fields)]
pub struct ListQuery {
    page: Option<i64>,
    limit: Option<i64>,
    search: Option<String>,
}
pub struct ValidatedQuery {
    pub page: i64,
    pub limit: i64,
    pub offset: i64,
    pub search: String,
}
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ScheduleQuery {
    page: Option<i64>,
    limit: Option<i64>,
    search: Option<String>,
    dormitory_id: Option<Uuid>,
    teacher_id: Option<Uuid>,
    class_id: Option<Uuid>,
    active: Option<bool>,
    day_of_week: Option<i16>,
}
pub struct ValidatedScheduleQuery {
    pub page: i64,
    pub limit: i64,
    pub offset: i64,
    pub search: String,
    pub dormitory_id: Option<Uuid>,
    pub teacher_id: Option<Uuid>,
    pub class_id: Option<Uuid>,
    pub active: Option<bool>,
    pub day_of_week: Option<i16>,
}
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TeacherQuery {
    page: Option<i64>,
    limit: Option<i64>,
    search: Option<String>,
    dormitory_id: Option<Uuid>,
    active: Option<bool>,
}
pub struct ValidatedTeacherQuery {
    pub page: i64,
    pub limit: i64,
    pub offset: i64,
    pub search: String,
    pub dormitory_id: Option<Uuid>,
    pub active: Option<bool>,
}
impl TeacherQuery {
    pub fn validate(self) -> Option<ValidatedTeacherQuery> {
        let base = ListQuery {
            page: self.page,
            limit: self.limit,
            search: self.search,
        }
        .validate()?;
        Some(ValidatedTeacherQuery {
            page: base.page,
            limit: base.limit,
            offset: base.offset,
            search: base.search,
            dormitory_id: self.dormitory_id,
            active: self.active,
        })
    }
}
impl ScheduleQuery {
    pub fn validate(self) -> Option<ValidatedScheduleQuery> {
        if self.day_of_week.is_some_and(|d| !(0..=6).contains(&d)) {
            return None;
        }
        let base = ListQuery {
            page: self.page,
            limit: self.limit,
            search: self.search,
        }
        .validate()?;
        Some(ValidatedScheduleQuery {
            page: base.page,
            limit: base.limit,
            offset: base.offset,
            search: base.search,
            dormitory_id: self.dormitory_id,
            teacher_id: self.teacher_id,
            class_id: self.class_id,
            active: self.active,
            day_of_week: self.day_of_week,
        })
    }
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
    async fn audit_denied(&self, actor: Uuid, request: Uuid, action: &str) -> Result<(), ()>;
    async fn list_teachers(
        &self,
        actor: Option<Uuid>,
        request: Uuid,
        q: &ValidatedTeacherQuery,
    ) -> Result<Option<(Vec<Value>, i64)>, ()>;
    async fn list_schedules(
        &self,
        actor: Option<Uuid>,
        request: Uuid,
        q: &ValidatedScheduleQuery,
    ) -> Result<Option<(Vec<Value>, i64)>, ()>;
    async fn create_schedule(
        &self,
        command: CreateSchedule<'_>,
    ) -> Result<CreateScheduleResult, ()>;
    async fn list_slots(
        &self,
        actor: Option<Uuid>,
        request: Uuid,
        q: &ValidatedQuery,
    ) -> Result<Option<(Vec<Value>, i64)>, ()>;
    async fn create_slot(&self, command: CreateSlot<'_>) -> Result<CreateScheduleResult, ()>;
    async fn assign_substitute(
        &self,
        command: AssignSubstitute<'_>,
    ) -> Result<CreateScheduleResult, ()>;
    async fn get_substitute(
        &self,
        actor: Option<Uuid>,
        request: Uuid,
        teacher: Uuid,
    ) -> Result<ReadSubstitute, ()>;
    async fn create_teacher(&self, command: CreateTeacher<'_>) -> Result<CreateScheduleResult, ()>;
    async fn get_homeroom(
        &self,
        actor: Option<Uuid>,
        request: Uuid,
        class_id: Uuid,
    ) -> Result<ReadSubstitute, ()>;
    async fn assign_homeroom(
        &self,
        command: AssignHomeroom<'_>,
    ) -> Result<CreateScheduleResult, ()>;
    async fn update_slot(&self, command: UpdateSlot<'_>) -> Result<CreateScheduleResult, ()>;
    async fn close_schedule(&self, command: CloseSchedule<'_>) -> Result<CreateScheduleResult, ()>;
    async fn update_teacher(&self, command: UpdateTeacher<'_>) -> Result<CreateScheduleResult, ()>;
    async fn set_teacher_status(
        &self,
        command: SetTeacherStatus<'_>,
    ) -> Result<CreateScheduleResult, ()>;
    async fn set_teacher_dormitories(
        &self,
        command: SetTeacherDormitories<'_>,
    ) -> Result<CreateScheduleResult, ()>;
    async fn close_homeroom(&self, command: CloseHomeroom<'_>) -> Result<CreateScheduleResult, ()>;
    async fn close_slot(&self, command: CloseSlot<'_>) -> Result<CreateScheduleResult, ()>;
    async fn get_teacher(
        &self,
        actor: Option<Uuid>,
        request: Uuid,
        teacher: Uuid,
    ) -> Result<ReadSubstitute, ()>;
    async fn schedule_reconciliation(
        &self,
        actor: Option<Uuid>,
        request: Uuid,
        q: &ValidatedQuery,
    ) -> Result<Option<(Vec<Value>, i64)>, ()>;
}
pub async fn schedule_reconciliation(
    repo: &impl Repository,
    actor: Option<Uuid>,
    request: Uuid,
    q: &ValidatedQuery,
) -> Result<(Vec<Value>, i64), Failure> {
    let result = repo
        .schedule_reconciliation(actor, request, q)
        .await
        .map_err(|_| Failure::Unavailable)?;
    if actor.is_none() {
        return Err(Failure::Unauthenticated);
    }
    result.ok_or(Failure::Forbidden)
}
pub async fn audit_denied(
    repo: &impl Repository,
    actor: Uuid,
    request: Uuid,
    action: &str,
) -> Result<(), Failure> {
    repo.audit_denied(actor, request, action)
        .await
        .map_err(|_| Failure::Unavailable)
}
pub async fn schedules(
    repo: &impl Repository,
    actor: Option<Uuid>,
    request: Uuid,
    q: &ValidatedScheduleQuery,
) -> Result<(Vec<Value>, i64), Failure> {
    let result = repo
        .list_schedules(actor, request, q)
        .await
        .map_err(|_| Failure::Unavailable)?;
    if actor.is_none() {
        return Err(Failure::Unauthenticated);
    }
    result.ok_or(Failure::Forbidden)
}
pub enum Failure {
    Unauthenticated,
    Forbidden,
    Unavailable,
}
pub enum ReadSubstitute {
    Found(Option<Value>),
    Unauthenticated,
    Forbidden,
    NotFound,
}
pub async fn get_teacher(
    repo: &impl Repository,
    actor: Option<Uuid>,
    request: Uuid,
    teacher: Uuid,
) -> Result<ReadSubstitute, Failure> {
    repo.get_teacher(actor, request, teacher)
        .await
        .map_err(|_| Failure::Unavailable)
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AssignHomeroomInput {
    pub teacher_id: Uuid,
}
pub struct AssignHomeroom<'a> {
    pub actor: Uuid,
    pub request: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub class_id: Uuid,
    pub input: &'a AssignHomeroomInput,
}
pub async fn get_homeroom(
    repo: &impl Repository,
    actor: Option<Uuid>,
    request: Uuid,
    class_id: Uuid,
) -> Result<ReadSubstitute, Failure> {
    repo.get_homeroom(actor, request, class_id)
        .await
        .map_err(|_| Failure::Unavailable)
}
pub async fn assign_homeroom(
    repo: &impl Repository,
    command: AssignHomeroom<'_>,
) -> Result<CreateScheduleResult, Failure> {
    repo.assign_homeroom(command)
        .await
        .map_err(|_| Failure::Unavailable)
}
pub async fn get_substitute(
    repo: &impl Repository,
    actor: Option<Uuid>,
    request: Uuid,
    teacher: Uuid,
) -> Result<ReadSubstitute, Failure> {
    repo.get_substitute(actor, request, teacher)
        .await
        .map_err(|_| Failure::Unavailable)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateScheduleInput {
    pub class_id: Uuid,
    pub subject_id: Uuid,
    pub teacher_id: Uuid,
    pub slot_id: Uuid,
    pub day_of_week: i16,
    pub replaces_schedule_id: Option<Uuid>,
    pub confirmed_conflict_ids: Option<Vec<Uuid>>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateSlotInput {
    pub dormitory_id: Uuid,
    pub slot_number: i32,
    pub start_time: String,
    pub end_time: String,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UpdateSlotInput {
    pub start_time: String,
    pub end_time: String,
    pub confirmed_conflict_ids: Option<Vec<Uuid>>,
}
impl UpdateSlotInput {
    pub fn validate(&self) -> bool {
        let candidate = CreateSlotInput {
            dormitory_id: Uuid::nil(),
            slot_number: 1,
            start_time: self.start_time.clone(),
            end_time: self.end_time.clone(),
        };
        if !candidate.validate() {
            return false;
        }
        if let Some(ids) = &self.confirmed_conflict_ids {
            if ids.len() > 100 {
                return false;
            }
            let unique: std::collections::HashSet<_> = ids.iter().collect();
            if unique.len() != ids.len() {
                return false;
            }
        }
        true
    }
}
pub struct UpdateSlot<'a> {
    pub actor: Uuid,
    pub request: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub slot_id: Uuid,
    pub input: &'a UpdateSlotInput,
}
pub struct CloseSchedule<'a> {
    pub actor: Uuid,
    pub request: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub schedule_id: Uuid,
}
pub struct CloseHomeroom<'a> {
    pub actor: Uuid,
    pub request: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub class_id: Uuid,
}
pub struct CloseSlot<'a> {
    pub actor: Uuid,
    pub request: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub slot_id: Uuid,
}
pub async fn close_slot(
    repo: &impl Repository,
    command: CloseSlot<'_>,
) -> Result<CreateScheduleResult, Failure> {
    repo.close_slot(command)
        .await
        .map_err(|_| Failure::Unavailable)
}
pub async fn close_homeroom(
    repo: &impl Repository,
    command: CloseHomeroom<'_>,
) -> Result<CreateScheduleResult, Failure> {
    repo.close_homeroom(command)
        .await
        .map_err(|_| Failure::Unavailable)
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UpdateTeacherInput {
    pub name: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SetTeacherStatusInput {
    pub active: bool,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SetTeacherDormitoriesInput {
    pub dormitory_ids: Vec<Uuid>,
}
impl SetTeacherDormitoriesInput {
    pub fn validate(&self) -> bool {
        let unique: std::collections::HashSet<_> = self.dormitory_ids.iter().collect();
        self.dormitory_ids.len() <= 100 && unique.len() == self.dormitory_ids.len()
    }
}
pub struct SetTeacherDormitories<'a> {
    pub actor: Uuid,
    pub request: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub teacher_id: Uuid,
    pub input: &'a SetTeacherDormitoriesInput,
}
pub async fn set_teacher_dormitories(
    repo: &impl Repository,
    command: SetTeacherDormitories<'_>,
) -> Result<CreateScheduleResult, Failure> {
    if !command.input.validate() {
        audit_denied(repo, command.actor, command.request, "teacher.dormitories").await?;
        return Ok(CreateScheduleResult::Invalid);
    }
    repo.set_teacher_dormitories(command)
        .await
        .map_err(|_| Failure::Unavailable)
}
pub struct SetTeacherStatus<'a> {
    pub actor: Uuid,
    pub request: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub teacher_id: Uuid,
    pub input: &'a SetTeacherStatusInput,
}
pub async fn set_teacher_status(
    repo: &impl Repository,
    command: SetTeacherStatus<'_>,
) -> Result<CreateScheduleResult, Failure> {
    repo.set_teacher_status(command)
        .await
        .map_err(|_| Failure::Unavailable)
}
impl UpdateTeacherInput {
    pub fn validate(&self) -> bool {
        !self.name.trim().is_empty() && self.name.len() <= 255
    }
}
pub struct UpdateTeacher<'a> {
    pub actor: Uuid,
    pub request: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub teacher_id: Uuid,
    pub input: &'a UpdateTeacherInput,
}
pub async fn update_teacher(
    repo: &impl Repository,
    command: UpdateTeacher<'_>,
) -> Result<CreateScheduleResult, Failure> {
    if !command.input.validate() {
        audit_denied(repo, command.actor, command.request, "teacher.update").await?;
        return Ok(CreateScheduleResult::Invalid);
    }
    repo.update_teacher(command)
        .await
        .map_err(|_| Failure::Unavailable)
}
pub async fn close_schedule(
    repo: &impl Repository,
    command: CloseSchedule<'_>,
) -> Result<CreateScheduleResult, Failure> {
    repo.close_schedule(command)
        .await
        .map_err(|_| Failure::Unavailable)
}
pub async fn update_slot(
    repo: &impl Repository,
    command: UpdateSlot<'_>,
) -> Result<CreateScheduleResult, Failure> {
    if !command.input.validate() {
        audit_denied(repo, command.actor, command.request, "slot.update").await?;
        return Ok(CreateScheduleResult::Invalid);
    }
    repo.update_slot(command)
        .await
        .map_err(|_| Failure::Unavailable)
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateTeacherInput {
    pub user_id: Uuid,
    pub name: String,
    pub dormitory_ids: Vec<Uuid>,
}
impl CreateTeacherInput {
    pub fn validate(&self) -> bool {
        let unique: std::collections::HashSet<_> = self.dormitory_ids.iter().collect();
        !self.name.trim().is_empty()
            && self.name.len() <= 255
            && !self.dormitory_ids.is_empty()
            && self.dormitory_ids.len() <= 100
            && unique.len() == self.dormitory_ids.len()
    }
}
pub struct CreateTeacher<'a> {
    pub actor: Uuid,
    pub request: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub input: &'a CreateTeacherInput,
}
pub async fn create_teacher(
    repo: &impl Repository,
    command: CreateTeacher<'_>,
) -> Result<CreateScheduleResult, Failure> {
    if !command.input.validate() {
        audit_denied(repo, command.actor, command.request, "teacher.create").await?;
        return Ok(CreateScheduleResult::Invalid);
    }
    repo.create_teacher(command)
        .await
        .map_err(|_| Failure::Unavailable)
}
impl CreateSlotInput {
    pub fn validate(&self) -> bool {
        (1..=999).contains(&self.slot_number)
            && super::domain::valid_slot_interval(&self.start_time, &self.end_time)
    }
}

pub struct CreateSlot<'a> {
    pub actor: Uuid,
    pub request: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub input: &'a CreateSlotInput,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AssignSubstituteInput {
    pub substitute_teacher_id: Uuid,
}
pub struct AssignSubstitute<'a> {
    pub actor: Uuid,
    pub request: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub teacher_id: Uuid,
    pub input: &'a AssignSubstituteInput,
}
pub async fn assign_substitute(
    repo: &impl Repository,
    command: AssignSubstitute<'_>,
) -> Result<CreateScheduleResult, Failure> {
    if command.teacher_id == command.input.substitute_teacher_id {
        audit_denied(repo, command.actor, command.request, "teacher.substitute").await?;
        return Ok(CreateScheduleResult::Invalid);
    }
    repo.assign_substitute(command)
        .await
        .map_err(|_| Failure::Unavailable)
}
pub async fn slots(
    repo: &impl Repository,
    actor: Option<Uuid>,
    request: Uuid,
    q: &ValidatedQuery,
) -> Result<(Vec<Value>, i64), Failure> {
    let result = repo
        .list_slots(actor, request, q)
        .await
        .map_err(|_| Failure::Unavailable)?;
    if actor.is_none() {
        return Err(Failure::Unauthenticated);
    }
    result.ok_or(Failure::Forbidden)
}
pub async fn create_slot(
    repo: &impl Repository,
    command: CreateSlot<'_>,
) -> Result<CreateScheduleResult, Failure> {
    if !command.input.validate() {
        audit_denied(repo, command.actor, command.request, "slot.create").await?;
        return Ok(CreateScheduleResult::Invalid);
    }
    repo.create_slot(command)
        .await
        .map_err(|_| Failure::Unavailable)
}
impl CreateScheduleInput {
    pub fn validate(&self) -> bool {
        if !(0..=6).contains(&self.day_of_week) {
            return false;
        }
        if let Some(ids) = &self.confirmed_conflict_ids {
            if ids.len() > 100 {
                return false;
            }
            let unique: std::collections::HashSet<_> = ids.iter().collect();
            if unique.len() != ids.len() {
                return false;
            }
        }
        true
    }
}
pub struct CreateSchedule<'a> {
    pub actor: Uuid,
    pub request: Uuid,
    pub session_hash: &'a [u8],
    pub csrf_hash: &'a [u8],
    pub input: &'a CreateScheduleInput,
}
pub enum CreateScheduleResult {
    Invalid,
    Created(Uuid),
    Conflicts(Vec<Value>),
    Forbidden,
    NotFound,
    Stale,
}
pub async fn create(
    repo: &impl Repository,
    command: CreateSchedule<'_>,
) -> Result<CreateScheduleResult, Failure> {
    if !command.input.validate() {
        audit_denied(repo, command.actor, command.request, "schedule.create").await?;
        return Ok(CreateScheduleResult::Invalid);
    }
    repo.create_schedule(command)
        .await
        .map_err(|_| Failure::Unavailable)
}
pub async fn list(
    repo: &impl Repository,
    actor: Option<Uuid>,
    request: Uuid,
    q: &ValidatedTeacherQuery,
) -> Result<(Vec<Value>, i64), Failure> {
    let result = repo
        .list_teachers(actor, request, q)
        .await
        .map_err(|_| Failure::Unavailable)?;
    if actor.is_none() {
        return Err(Failure::Unauthenticated);
    }
    result.ok_or(Failure::Forbidden)
}

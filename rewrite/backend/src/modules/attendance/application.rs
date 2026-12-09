use super::domain::{AttendanceStatus, distinct_students};
use serde::Deserialize;
use uuid::Uuid;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PreviewQuery {
    pub schedule_id: Uuid,
    pub date: String,
}
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MonitorQuery {
    pub page: Option<i64>,
    pub limit: Option<i64>,
    pub state: Option<String>,
    pub dormitory_id: Option<Uuid>,
    pub search: Option<String>,
}

pub struct ValidatedMonitorQuery {
    pub page: i64,
    pub limit: i64,
    pub offset: i64,
    pub state: Option<String>,
    pub dormitory_id: Option<Uuid>,
    pub search: Option<String>,
}

pub struct MonitorSummary {
    pub open: i64,
    pub saved: i64,
    pub needs_reconciliation: i64,
    pub total: i64,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CorrectionListQuery {
    pub class_id: Uuid,
    pub date: String,
    pub page: Option<i64>,
    pub limit: Option<i64>,
}
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TeacherAttendanceQuery {
    pub page: Option<i64>,
    pub limit: Option<i64>,
    pub teacher_id: Option<Uuid>,
    pub dormitory_id: Option<Uuid>,
    pub status: Option<String>,
    pub source: Option<String>,
    pub from: Option<String>,
    pub to: Option<String>,
}
impl TeacherAttendanceQuery {
    pub fn validate(&self) -> Option<(i64, i64, i64)> {
        if self
            .status
            .as_deref()
            .is_some_and(|v| AttendanceStatus::parse(v).is_none())
        {
            return None;
        }
        if self
            .source
            .as_deref()
            .is_some_and(|v| !matches!(v, "CURRENT" | "LEGACY"))
        {
            return None;
        }
        if self
            .from
            .as_deref()
            .is_some_and(|v| !crate::modules::student::valid_business_date(v))
            || self
                .to
                .as_deref()
                .is_some_and(|v| !crate::modules::student::valid_business_date(v))
            || matches!((&self.from, &self.to), (Some(a), Some(b)) if a > b)
        {
            return None;
        }
        MonitorQuery {
            page: self.page,
            limit: self.limit,
            ..Default::default()
        }
        .validate_pagination()
    }
}
impl CorrectionListQuery {
    pub fn validate(&self) -> Option<(i64, i64, i64)> {
        if !crate::modules::student::valid_business_date(&self.date) {
            return None;
        }
        MonitorQuery {
            page: self.page,
            limit: self.limit,
            ..Default::default()
        }
        .validate_pagination()
    }
}
impl MonitorQuery {
    pub fn validate_pagination(&self) -> Option<(i64, i64, i64)> {
        let page = self.page.unwrap_or(1);
        let limit = self.limit.unwrap_or(25);
        if page < 1 || !(1..=100).contains(&limit) {
            return None;
        }
        Some((page, limit, (page - 1).checked_mul(limit)?))
    }

    pub fn validate(&self) -> Option<ValidatedMonitorQuery> {
        let (page, limit, offset) = self.validate_pagination()?;
        if self
            .state
            .as_deref()
            .is_some_and(|s| !matches!(s, "OPEN" | "SAVED" | "NEEDS_RECONCILIATION"))
        {
            return None;
        }
        let search = self
            .search
            .as_deref()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        if search.as_ref().is_some_and(|s| s.len() > 100) {
            return None;
        }
        Some(ValidatedMonitorQuery {
            page,
            limit,
            offset,
            state: self.state.clone(),
            dormitory_id: self.dormitory_id,
            search,
        })
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SubmitInput {
    pub schedule_id: Uuid,
    pub date: String,
    pub idempotency_key: Uuid,
    pub records: Vec<RecordInput>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecordInput {
    pub student_id: Uuid,
    pub status: String,
    pub note: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CorrectionInput {
    pub expected_revision: i32,
    pub status: String,
    pub reason: String,
}
impl CorrectionInput {
    pub fn valid(&self) -> bool {
        self.expected_revision >= 0
            && AttendanceStatus::parse(&self.status).is_some()
            && !self.reason.trim().is_empty()
            && self.reason.len() <= 1000
    }
}
impl SubmitInput {
    pub fn valid(&self) -> bool {
        crate::modules::student::valid_business_date(&self.date)
            && !self.records.is_empty()
            && self.records.len() <= 500
            && self.records.iter().all(|r| {
                AttendanceStatus::parse(&r.status).is_some()
                    && r.note.as_ref().is_none_or(|n| n.len() <= 1000)
            })
            && distinct_students(
                &self
                    .records
                    .iter()
                    .map(|r| r.student_id)
                    .collect::<Vec<_>>(),
            )
    }
}

pub enum SubmitFailure {
    Invalid,
    Forbidden,
    NotFound,
    Conflict,
    Unavailable,
}
pub enum SubmitOutcome {
    Created(Uuid),
    Replayed(Uuid),
}
pub struct Context<'a> {
    pub actor: Uuid,
    pub session: &'a [u8],
    pub csrf: &'a [u8],
    pub request: Uuid,
}
pub trait Repository {
    async fn correction_list(
        &self,
        actor: Uuid,
        request: Uuid,
        query: &CorrectionListQuery,
        limit: i64,
        offset: i64,
    ) -> Result<(Vec<serde_json::Value>, i64), SubmitFailure>;
    async fn monitor(
        &self,
        actor: Uuid,
        request: Uuid,
        query: &ValidatedMonitorQuery,
    ) -> Result<(Vec<serde_json::Value>, i64, MonitorSummary), SubmitFailure>;
    async fn correct(
        &self,
        context: Context<'_>,
        record: Uuid,
        input: &CorrectionInput,
    ) -> Result<(), SubmitFailure>;
    async fn preview(
        &self,
        actor: Uuid,
        request: Uuid,
        query: &PreviewQuery,
    ) -> Result<serde_json::Value, SubmitFailure>;
    async fn invalid(&self, actor: Uuid, request: Uuid, action: &str) -> Result<(), SubmitFailure>;
    async fn submit(
        &self,
        context: Context<'_>,
        input: &SubmitInput,
    ) -> Result<SubmitOutcome, SubmitFailure>;
    async fn teacher_list(
        &self,
        actor: Uuid,
        request: Uuid,
        query: &TeacherAttendanceQuery,
        limit: i64,
        offset: i64,
    ) -> Result<(Vec<serde_json::Value>, i64), SubmitFailure>;
    async fn teacher_correct(
        &self,
        context: Context<'_>,
        record: Uuid,
        input: &CorrectionInput,
    ) -> Result<(), SubmitFailure>;
}
pub async fn teacher_correct(
    repo: &impl Repository,
    context: Context<'_>,
    record: Uuid,
    input: &CorrectionInput,
) -> Result<(), SubmitFailure> {
    if !input.valid() {
        repo.invalid(context.actor, context.request, "attendance.teacher_correct")
            .await?;
        return Err(SubmitFailure::Invalid);
    }
    repo.teacher_correct(context, record, input).await
}
pub async fn correct(
    repo: &impl Repository,
    context: Context<'_>,
    record: Uuid,
    input: &CorrectionInput,
) -> Result<(), SubmitFailure> {
    if !input.valid() {
        repo.invalid(context.actor, context.request, "attendance.correct")
            .await?;
        return Err(SubmitFailure::Invalid);
    }
    repo.correct(context, record, input).await
}
pub async fn preview(
    repo: &impl Repository,
    actor: Uuid,
    request: Uuid,
    query: &PreviewQuery,
) -> Result<serde_json::Value, SubmitFailure> {
    if !crate::modules::student::valid_business_date(&query.date) {
        repo.invalid(actor, request, "attendance.preview").await?;
        return Err(SubmitFailure::Invalid);
    }
    repo.preview(actor, request, query).await
}
pub async fn submit(
    repo: &impl Repository,
    context: Context<'_>,
    input: &SubmitInput,
) -> Result<SubmitOutcome, SubmitFailure> {
    if !input.valid() {
        repo.invalid(context.actor, context.request, "attendance.submit")
            .await?;
        return Err(SubmitFailure::Invalid);
    }
    repo.submit(context, input).await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input() -> SubmitInput {
        SubmitInput {
            schedule_id: Uuid::new_v4(),
            date: "2026-12-05".into(),
            idempotency_key: Uuid::new_v4(),
            records: vec![RecordInput {
                student_id: Uuid::new_v4(),
                status: "PRESENT".into(),
                note: None,
            }],
        }
    }

    #[test]
    fn rejects_invalid_dates_statuses_and_duplicate_students() {
        let mut value = input();
        assert!(value.valid());
        value.date = "2026-02-30".into();
        assert!(!value.valid());
        value.date = "2026-12-05".into();
        value.records[0].status = "".into();
        assert!(!value.valid());
        value.records[0].status = "PRESENT".into();
        value.records.push(RecordInput {
            student_id: value.records[0].student_id,
            status: "ABSENT".into(),
            note: None,
        });
        assert!(!value.valid());
    }

    #[test]
    fn validates_teacher_attendance_query_filters() {
        assert!(
            TeacherAttendanceQuery {
                status: Some("ABSENT".into()),
                source: Some("LEGACY".into()),
                from: Some("2026-12-01".into()),
                to: Some("2026-12-08".into()),
                ..Default::default()
            }
            .validate()
            .is_some()
        );
        assert!(
            TeacherAttendanceQuery {
                source: Some("INVALID".into()),
                ..Default::default()
            }
            .validate()
            .is_none()
        );
        assert!(
            TeacherAttendanceQuery {
                from: Some("2026-12-08".into()),
                to: Some("2026-12-01".into()),
                ..Default::default()
            }
            .validate()
            .is_none()
        );
    }
}

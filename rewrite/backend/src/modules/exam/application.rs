use super::domain;
use serde::Deserialize;
use uuid::Uuid;

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ListExamRegistrationsQuery {
    pub page: Option<i64>,
    pub limit: Option<i64>,
    pub status: Option<String>,
    pub source: Option<String>,
    pub dormitory_id: Option<Uuid>,
    pub student_id: Option<Uuid>,
    pub sks_version_id: Option<Uuid>,
    pub date: Option<String>,
    pub search: Option<String>,
}

pub struct ValidatedListQuery {
    pub page: i64,
    pub limit: i64,
    pub offset: i64,
    pub status: Option<String>,
    pub source: Option<String>,
    pub dormitory_id: Option<Uuid>,
    pub student_id: Option<Uuid>,
    pub sks_version_id: Option<Uuid>,
    pub date: Option<String>,
    pub search: Option<String>,
}

impl ListExamRegistrationsQuery {
    pub fn validate(self) -> Option<ValidatedListQuery> {
        let page = self.page.unwrap_or(1);
        let limit = self.limit.unwrap_or(25);
        if page < 1 || !(1..=100).contains(&limit) {
            return None;
        }
        let offset = (page - 1).checked_mul(limit)?;
        if self
            .status
            .as_deref()
            .is_some_and(|v| !domain::valid_status_filter(v))
        {
            return None;
        }
        if self
            .source
            .as_deref()
            .is_some_and(|v| !domain::valid_source_filter(v))
        {
            return None;
        }
        if self
            .date
            .as_deref()
            .is_some_and(|v| !domain::valid_iso_date(v))
        {
            return None;
        }
        let search = self
            .search
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        if search.as_ref().is_some_and(|s| s.len() > 100) {
            return None;
        }
        Some(ValidatedListQuery {
            page,
            limit,
            offset,
            status: self.status,
            source: self.source,
            dormitory_id: self.dormitory_id,
            student_id: self.student_id,
            sks_version_id: self.sks_version_id,
            date: self.date,
            search,
        })
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateExamRegistrationInput {
    pub student_id: Uuid,
    pub sks_version_id: Uuid,
    pub scheduled_at: Option<String>,
}

impl CreateExamRegistrationInput {
    pub fn valid(&self) -> bool {
        self.scheduled_at
            .as_deref()
            .is_none_or(|v| domain::parse_rfc3339(v).is_some())
    }
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CancelExamRegistrationInput {
    pub expected_revision: i32,
}

impl CancelExamRegistrationInput {
    pub fn valid(&self) -> bool {
        self.expected_revision >= 0
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecordExamResultInput {
    pub score: f64,
    pub expected_revision: i32,
    pub reason: Option<String>,
}

impl RecordExamResultInput {
    pub fn valid(&self) -> bool {
        self.expected_revision >= 0
            && domain::valid_score(self.score)
            && self
                .reason
                .as_deref()
                .is_none_or(|v| v.trim().len() <= 1000)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_exam_inputs() {
        let create = CreateExamRegistrationInput {
            student_id: Uuid::new_v4(),
            sks_version_id: Uuid::new_v4(),
            scheduled_at: Some("2026-12-09T09:00:00+07:00".into()),
        };
        assert!(create.valid());

        let result = RecordExamResultInput {
            score: 88.5,
            expected_revision: 0,
            reason: None,
        };
        assert!(result.valid());

        let invalid_score = RecordExamResultInput {
            score: 105.0,
            expected_revision: 0,
            reason: None,
        };
        assert!(!invalid_score.valid());
    }
}

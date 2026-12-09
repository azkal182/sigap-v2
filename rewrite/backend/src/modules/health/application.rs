use super::domain;
use serde::Deserialize;
use uuid::Uuid;

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ListHealthVisitsQuery {
    pub page: Option<i64>,
    pub limit: Option<i64>,
    pub state: Option<String>,
    pub source: Option<String>,
    pub dormitory_id: Option<Uuid>,
    pub student_id: Option<Uuid>,
    pub search: Option<String>,
}

pub struct ValidatedListQuery {
    pub page: i64,
    pub limit: i64,
    pub offset: i64,
    pub state: Option<String>,
    pub source: Option<String>,
    pub dormitory_id: Option<Uuid>,
    pub student_id: Option<Uuid>,
    pub search: Option<String>,
}

impl ListHealthVisitsQuery {
    pub fn validate(self) -> Option<ValidatedListQuery> {
        let page = self.page.unwrap_or(1);
        let limit = self.limit.unwrap_or(25);
        if page < 1 || !(1..=100).contains(&limit) {
            return None;
        }
        let offset = (page - 1).checked_mul(limit)?;
        if self
            .state
            .as_deref()
            .is_some_and(|v| !domain::valid_state_filter(v))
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
            state: self.state,
            source: self.source,
            dormitory_id: self.dormitory_id,
            student_id: self.student_id,
            search,
        })
    }
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct StudentLookupQuery {
    pub search: Option<String>,
    pub limit: Option<i64>,
}

pub struct ValidatedLookupQuery {
    pub search: String,
    pub limit: i64,
}

impl StudentLookupQuery {
    pub fn validate(self) -> Option<ValidatedLookupQuery> {
        let search = self.search.map(|s| s.trim().to_string())?;
        if search.is_empty() || search.len() > 100 {
            return None;
        }
        let limit = self.limit.unwrap_or(15);
        if !(1..=25).contains(&limit) {
            return None;
        }
        Some(ValidatedLookupQuery { search, limit })
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateHealthVisitInput {
    pub student_id: Uuid,
    pub arrived_at: Option<String>,
    #[serde(default)]
    pub is_inpatient: bool,
    pub complaint: String,
    pub care_note: Option<String>,
}

impl CreateHealthVisitInput {
    pub fn valid(&self) -> bool {
        if !domain::valid_complaint(&self.complaint)
            || !domain::valid_care_note(self.care_note.as_deref())
        {
            return false;
        }
        self.arrived_at
            .as_deref()
            .is_none_or(|v| domain::parse_rfc3339(v).is_some())
    }
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ReturnHealthVisitInput {
    pub returned_at: Option<String>,
    pub expected_revision: i32,
}

impl ReturnHealthVisitInput {
    pub fn valid(&self) -> bool {
        self.expected_revision >= 0
            && self
                .returned_at
                .as_deref()
                .is_none_or(|v| domain::parse_rfc3339(v).is_some())
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CorrectHealthVisitInput {
    pub expected_revision: i32,
    pub arrived_at: String,
    pub returned_at: Option<String>,
    pub is_inpatient: bool,
    pub complaint: String,
    pub care_note: Option<String>,
    pub reason: String,
}

impl CorrectHealthVisitInput {
    pub fn valid(&self) -> bool {
        if self.expected_revision < 0
            || !domain::valid_complaint(&self.complaint)
            || !domain::valid_care_note(self.care_note.as_deref())
            || !domain::valid_reason(&self.reason)
        {
            return false;
        }
        let Some(arrived) = domain::parse_rfc3339(&self.arrived_at) else {
            return false;
        };
        if let Some(ret_str) = self.returned_at.as_deref() {
            let Some(ret) = domain::parse_rfc3339(ret_str) else {
                return false;
            };
            if ret < arrived {
                return false;
            }
        }
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_health_visit_create_and_correction_inputs() {
        let valid_create = CreateHealthVisitInput {
            student_id: Uuid::new_v4(),
            arrived_at: Some("2026-12-08T08:00:00+07:00".into()),
            is_inpatient: true,
            complaint: "Demam ringan".into(),
            care_note: Some("Observasi 1 malam".into()),
        };
        assert!(valid_create.valid());

        let valid_corr = CorrectHealthVisitInput {
            expected_revision: 0,
            arrived_at: "2026-12-08T08:00:00+07:00".into(),
            returned_at: Some("2026-12-08T11:00:00+07:00".into()),
            is_inpatient: false,
            complaint: "Demam ringan".into(),
            care_note: None,
            reason: "Koreksi jam kembali ke kamar".into(),
        };
        assert!(valid_corr.valid());

        let inverted_corr = CorrectHealthVisitInput {
            returned_at: Some("2026-12-08T07:00:00+07:00".into()),
            ..valid_corr
        };
        assert!(!inverted_corr.valid());

        assert!(
            StudentLookupQuery {
                search: Some("2026".into()),
                limit: Some(15),
            }
            .validate()
            .is_some()
        );
        assert!(
            StudentLookupQuery {
                search: None,
                limit: None,
            }
            .validate()
            .is_none()
        );
    }
}

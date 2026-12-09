use super::domain;
use serde::Deserialize;
use uuid::Uuid;

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ListGatePassesQuery {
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

impl ListGatePassesQuery {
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
pub struct RecordDepartureInput {
    pub student_id: Uuid,
    pub departed_at: Option<String>,
    pub expected_return_at: Option<String>,
    pub destination: String,
    pub note: Option<String>,
}

impl RecordDepartureInput {
    pub fn valid(&self) -> bool {
        if !domain::valid_destination(&self.destination)
            || !domain::valid_note(self.note.as_deref())
        {
            return false;
        }
        let departed = match self.departed_at.as_deref() {
            Some(v) => match domain::parse_rfc3339(v) {
                Some(dt) => Some(dt),
                None => return false,
            },
            None => None,
        };
        if let Some(exp_str) = self.expected_return_at.as_deref() {
            let Some(exp) = domain::parse_rfc3339(exp_str) else {
                return false;
            };
            if let Some(dep) = departed
                && exp < dep
            {
                return false;
            }
        }
        true
    }
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct RecordReturnInput {
    pub returned_at: Option<String>,
    pub expected_revision: i32,
}

impl RecordReturnInput {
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
pub struct ExtendGatePassInput {
    pub expected_revision: i32,
    pub expected_return_at: String,
    pub reason: Option<String>,
}

impl ExtendGatePassInput {
    pub fn valid(&self) -> bool {
        if self.expected_revision < 0 || domain::parse_rfc3339(&self.expected_return_at).is_none() {
            return false;
        }
        if let Some(reason) = self.reason.as_deref() {
            let trimmed = reason.trim();
            if trimmed.len() > 1000 {
                return false;
            }
        }
        true
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CorrectGatePassInput {
    pub expected_revision: i32,
    pub departed_at: String,
    pub expected_return_at: Option<String>,
    pub returned_at: Option<String>,
    pub destination: String,
    pub note: Option<String>,
    pub reason: String,
}

impl CorrectGatePassInput {
    pub fn valid(&self) -> bool {
        if self.expected_revision < 0
            || !domain::valid_destination(&self.destination)
            || !domain::valid_note(self.note.as_deref())
            || !domain::valid_reason(&self.reason)
        {
            return false;
        }
        let Some(dep) = domain::parse_rfc3339(&self.departed_at) else {
            return false;
        };
        if let Some(exp_str) = self.expected_return_at.as_deref() {
            let Some(exp) = domain::parse_rfc3339(exp_str) else {
                return false;
            };
            if exp < dep {
                return false;
            }
        }
        if let Some(ret_str) = self.returned_at.as_deref() {
            let Some(ret) = domain::parse_rfc3339(ret_str) else {
                return false;
            };
            if ret < dep {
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
    fn validates_departure_and_correction_inputs() {
        let valid_dep = RecordDepartureInput {
            student_id: Uuid::new_v4(),
            departed_at: Some("2026-12-08T08:00:00+07:00".into()),
            expected_return_at: Some("2026-12-08T12:00:00+07:00".into()),
            destination: "Klinik".into(),
            note: None,
        };
        assert!(valid_dep.valid());

        let inverted_dep = RecordDepartureInput {
            expected_return_at: Some("2026-12-08T07:00:00+07:00".into()),
            ..valid_dep
        };
        assert!(!inverted_dep.valid());

        let valid_corr = CorrectGatePassInput {
            expected_revision: 0,
            departed_at: "2026-12-08T08:00:00+07:00".into(),
            expected_return_at: None,
            returned_at: Some("2026-12-08T10:00:00+07:00".into()),
            destination: "Klinik".into(),
            note: None,
            reason: "Salah catat jam kembali".into(),
        };
        assert!(valid_corr.valid());

        assert!(
            StudentLookupQuery {
                search: Some("  Ahmad  ".into()),
                limit: Some(10),
            }
            .validate()
            .is_some()
        );
        assert!(
            StudentLookupQuery {
                search: Some("   ".into()),
                limit: None,
            }
            .validate()
            .is_none()
        );
        assert!(
            StudentLookupQuery {
                search: Some("Ahmad".into()),
                limit: Some(30),
            }
            .validate()
            .is_none()
        );

        let valid_ext = ExtendGatePassInput {
            expected_revision: 1,
            expected_return_at: "2026-12-10T17:00:00+07:00".into(),
            reason: Some("Perpanjang izin pulang ke rumah".into()),
        };
        assert!(valid_ext.valid());

        let invalid_ext = ExtendGatePassInput {
            expected_revision: 1,
            expected_return_at: "not-a-timestamp".into(),
            reason: None,
        };
        assert!(!invalid_ext.valid());
    }
}

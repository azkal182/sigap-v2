use super::domain;
use serde::Deserialize;
use uuid::Uuid;

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AttendanceReportQuery {
    pub date_from: Option<String>,
    pub date_to: Option<String>,
    pub dormitory_id: Option<Uuid>,
    pub class_id: Option<Uuid>,
}

pub struct ValidatedAttendanceReportQuery {
    pub date_from: Option<String>,
    pub date_to: Option<String>,
    pub dormitory_id: Option<Uuid>,
    pub class_id: Option<Uuid>,
}

impl AttendanceReportQuery {
    pub fn validate(self) -> Option<ValidatedAttendanceReportQuery> {
        if self
            .date_from
            .as_deref()
            .is_some_and(|v| !domain::valid_iso_date(v))
        {
            return None;
        }
        if self
            .date_to
            .as_deref()
            .is_some_and(|v| !domain::valid_iso_date(v))
        {
            return None;
        }
        if let (Some(from), Some(to)) = (&self.date_from, &self.date_to)
            && from > to
        {
            return None;
        }
        Some(ValidatedAttendanceReportQuery {
            date_from: self.date_from,
            date_to: self.date_to,
            dormitory_id: self.dormitory_id,
            class_id: self.class_id,
        })
    }
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProgressReportQuery {
    pub dormitory_id: Option<Uuid>,
    pub track_id: Option<Uuid>,
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HomeroomReportQuery {
    pub class_id: Option<Uuid>,
    pub month: Option<String>,
}

impl HomeroomReportQuery {
    pub fn valid(&self) -> bool {
        self.month.as_deref().is_none_or(domain::valid_year_month)
    }
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct MonthExportQuery {
    pub month: Option<String>,
}

impl MonthExportQuery {
    pub fn valid(&self) -> bool {
        self.month.as_deref().is_none_or(domain::valid_year_month)
    }
}

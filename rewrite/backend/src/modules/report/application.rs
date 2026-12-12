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
    pub dormitory_ids: Option<String>,
    pub track_id: Option<Uuid>,
}

pub struct ValidatedProgressReportQuery {
    pub dormitory_ids: Vec<Uuid>,
    pub track_id: Option<Uuid>,
}

impl ProgressReportQuery {
    pub fn validate(self) -> Option<ValidatedProgressReportQuery> {
        let mut ids = Vec::new();
        if let Some(id) = self.dormitory_id {
            ids.push(id);
        }
        if let Some(raw) = self.dormitory_ids {
            for part in raw.split(',').map(str::trim).filter(|s| !s.is_empty()) {
                let id = Uuid::parse_str(part).ok()?;
                if !ids.contains(&id) {
                    ids.push(id);
                }
                if ids.len() > 50 {
                    return None;
                }
            }
        }
        Some(ValidatedProgressReportQuery {
            dormitory_ids: ids,
            track_id: self.track_id,
        })
    }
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
pub struct StudentMonthlyPdfQuery {
    pub month: Option<String>,
    pub class_id: Option<Uuid>,
}

impl StudentMonthlyPdfQuery {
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

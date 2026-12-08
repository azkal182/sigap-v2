use super::domain;
use serde::Deserialize;

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ListEventsQuery {
    pub page: Option<i64>,
    pub limit: Option<i64>,
    pub domain: Option<String>,
    pub status: Option<String>,
    pub comparison_status: Option<String>,
    pub event_type: Option<String>,
    pub from: Option<String>,
    pub to: Option<String>,
}

pub struct ValidatedEventsQuery {
    pub page: i64,
    pub limit: i64,
    pub offset: i64,
    pub domain: Option<String>,
    pub status: Option<String>,
    pub comparison_status: Option<String>,
    pub event_type: Option<String>,
    pub from: Option<String>,
    pub to: Option<String>,
}

fn valid_date(value: &str) -> bool {
    if !value.is_ascii()
        || value.len() != 10
        || value.as_bytes()[4] != b'-'
        || value.as_bytes()[7] != b'-'
    {
        return false;
    }
    let (Ok(year), Ok(month), Ok(day)) = (
        value[0..4].parse::<i32>(),
        value[5..7].parse::<u8>(),
        value[8..10].parse::<u8>(),
    ) else {
        return false;
    };
    if year == 0 {
        return false;
    }
    time::Month::try_from(month)
        .ok()
        .and_then(|m| time::Date::from_calendar_date(year, m, day).ok())
        .is_some()
}

impl ListEventsQuery {
    pub fn validate(self) -> Option<ValidatedEventsQuery> {
        let page = self.page.unwrap_or(1);
        let limit = self.limit.unwrap_or(25);
        if page < 1 || !(1..=100).contains(&limit) {
            return None;
        }
        let offset = (page - 1).checked_mul(limit)?;
        if self
            .domain
            .as_deref()
            .is_some_and(|v| !domain::valid_domain(v))
        {
            return None;
        }
        if self
            .status
            .as_deref()
            .is_some_and(|v| !domain::valid_execution_status(v))
        {
            return None;
        }
        if self
            .comparison_status
            .as_deref()
            .is_some_and(|v| !domain::valid_comparison_status(v))
        {
            return None;
        }
        if self
            .event_type
            .as_deref()
            .is_some_and(|v| !domain::valid_event_type(v))
        {
            return None;
        }
        if self.from.as_deref().is_some_and(|v| !valid_date(v))
            || self.to.as_deref().is_some_and(|v| !valid_date(v))
            || matches!((&self.from, &self.to), (Some(a), Some(b)) if a > b)
        {
            return None;
        }
        Some(ValidatedEventsQuery {
            page,
            limit,
            offset,
            domain: self.domain,
            status: self.status,
            comparison_status: self.comparison_status,
            event_type: self.event_type,
            from: self.from,
            to: self.to,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_shadow_events_query_filters_and_pagination() {
        assert!(
            ListEventsQuery {
                page: Some(1),
                limit: Some(25),
                domain: Some("attendance".into()),
                status: Some("FAILED".into()),
                comparison_status: Some("MISMATCH".into()),
                event_type: Some("attendance.submit".into()),
                from: Some("2026-12-01".into()),
                to: Some("2026-12-08".into()),
            }
            .validate()
            .is_some()
        );
        assert!(
            ListEventsQuery {
                from: Some("2026-12-08".into()),
                to: Some("2026-12-01".into()),
                ..Default::default()
            }
            .validate()
            .is_none()
        );
        assert!(
            ListEventsQuery {
                status: Some("INVALID".into()),
                ..Default::default()
            }
            .validate()
            .is_none()
        );
        assert!(
            ListEventsQuery {
                limit: Some(101),
                ..Default::default()
            }
            .validate()
            .is_none()
        );
    }
}

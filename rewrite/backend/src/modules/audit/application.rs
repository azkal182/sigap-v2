use serde::Deserialize;
use uuid::Uuid;

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ListQuery {
    pub page: Option<i64>,
    pub limit: Option<i64>,
    pub actor_id: Option<Uuid>,
    pub target_id: Option<Uuid>,
    pub action: Option<String>,
    pub outcome: Option<String>,
    pub from: Option<String>,
    pub to: Option<String>,
}
pub struct ValidatedQuery {
    pub page: i64,
    pub limit: i64,
    pub offset: i64,
    pub actor_id: Option<Uuid>,
    pub target_id: Option<Uuid>,
    pub action: Option<String>,
    pub outcome: Option<String>,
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
impl ListQuery {
    pub fn validate(self) -> Option<ValidatedQuery> {
        let page = self.page.unwrap_or(1);
        let limit = self.limit.unwrap_or(25);
        if page < 1 || !(1..=100).contains(&limit) {
            return None;
        }
        let offset = (page - 1).checked_mul(limit)?;
        if self.action.as_ref().is_some_and(|v| {
            v.is_empty()
                || v.len() > 80
                || !v
                    .bytes()
                    .all(|c| c.is_ascii_lowercase() || c == b'.' || c == b'_')
        }) {
            return None;
        }
        if self
            .outcome
            .as_deref()
            .is_some_and(|v| !matches!(v, "success" | "denied"))
        {
            return None;
        }
        if self.from.as_deref().is_some_and(|v| !valid_date(v))
            || self.to.as_deref().is_some_and(|v| !valid_date(v))
            || matches!((&self.from,&self.to),(Some(a),Some(b)) if a>b)
        {
            return None;
        }
        Some(ValidatedQuery {
            page,
            limit,
            offset,
            actor_id: self.actor_id,
            target_id: self.target_id,
            action: self.action,
            outcome: self.outcome,
            from: self.from,
            to: self.to,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_dates_filters_and_pagination() {
        assert!(
            ListQuery {
                from: Some("2024-02-29".into()),
                to: Some("2024-03-01".into()),
                ..Default::default()
            }
            .validate()
            .is_some()
        );
        for date in ["2023-02-29", "2024-13-01", "é024-01-01", "2024-01-32"] {
            assert!(
                ListQuery {
                    from: Some(date.into()),
                    ..Default::default()
                }
                .validate()
                .is_none()
            );
        }
        assert!(
            ListQuery {
                from: Some("2024-03-01".into()),
                to: Some("2024-02-29".into()),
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
                action: Some("x'; DROP TABLE".into()),
                ..Default::default()
            }
            .validate()
            .is_none()
        );
    }
}

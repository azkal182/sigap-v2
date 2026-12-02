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

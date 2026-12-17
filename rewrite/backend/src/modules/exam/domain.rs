pub use crate::shared::time::{parse_rfc3339, valid_business_date as valid_iso_date};

pub fn valid_status_filter(value: &str) -> bool {
    matches!(value, "PENDING" | "COMPLETED" | "CANCELLED")
}

pub fn valid_source_filter(value: &str) -> bool {
    matches!(value, "OPERATIONAL" | "LEGACY")
}

pub fn valid_score(score: f64) -> bool {
    score.is_finite() && (0.0..=100.0).contains(&score)
}

pub fn valid_reason(value: &str) -> bool {
    let trimmed = value.trim();
    !trimmed.is_empty() && trimmed.len() <= 1000
}

pub fn is_passed(score: f64, passing_grade: i32) -> bool {
    score >= f64::from(passing_grade)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_exam_domain_rules() {
        assert!(valid_score(0.0));
        assert!(valid_score(87.5));
        assert!(valid_score(100.0));
        assert!(!valid_score(-1.0));
        assert!(!valid_score(100.5));
        assert!(!valid_score(f64::NAN));
        assert!(is_passed(75.0, 75));
        assert!(!is_passed(74.9, 75));
        assert!(valid_iso_date("2026-12-09"));
        assert!(!valid_iso_date("2026-02-30"));
        assert!(valid_status_filter("PENDING"));
        assert!(!valid_status_filter("PASSED"));
        assert!(valid_source_filter("LEGACY"));
        assert!(!valid_source_filter("OTHER"));
    }
}

pub use crate::modules::security::domain::parse_rfc3339;

pub fn valid_complaint(value: &str) -> bool {
    let trimmed = value.trim();
    !trimmed.is_empty() && trimmed.len() <= 1000
}

pub fn valid_care_note(value: Option<&str>) -> bool {
    value.is_none_or(|v| v.len() <= 1000)
}

pub fn valid_reason(value: &str) -> bool {
    let trimmed = value.trim();
    !trimmed.is_empty() && trimmed.len() <= 1000
}

pub fn valid_state_filter(value: &str) -> bool {
    matches!(value, "ACTIVE" | "INPATIENT" | "RETURNED")
}

pub fn valid_source_filter(value: &str) -> bool {
    matches!(value, "OPERATIONAL" | "LEGACY")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_health_visit_fields() {
        assert!(valid_complaint("Demam sejak malam"));
        assert!(!valid_complaint("   "));
        assert!(valid_care_note(None));
        assert!(valid_care_note(Some("Istirahat di ruang UKS")));
        assert!(valid_reason("Koreksi jam kembali ke kamar"));
        assert!(!valid_reason(""));
        assert!(valid_state_filter("ACTIVE"));
        assert!(valid_state_filter("INPATIENT"));
        assert!(valid_state_filter("RETURNED"));
        assert!(!valid_state_filter("OUT"));
        assert!(valid_source_filter("OPERATIONAL"));
        assert!(valid_source_filter("LEGACY"));
        assert!(!valid_source_filter("OTHER"));
    }
}

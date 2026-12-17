pub use crate::shared::time::parse_rfc3339;

pub fn valid_destination(value: &str) -> bool {
    let trimmed = value.trim();
    !trimmed.is_empty() && trimmed.len() <= 200
}

pub fn valid_note(value: Option<&str>) -> bool {
    value.is_none_or(|v| v.len() <= 500)
}

pub fn valid_reason(value: &str) -> bool {
    let trimmed = value.trim();
    !trimmed.is_empty() && trimmed.len() <= 1000
}

pub fn valid_state_filter(value: &str) -> bool {
    matches!(value, "OUT" | "RETURNED" | "OVERDUE")
}

pub fn valid_source_filter(value: &str) -> bool {
    matches!(value, "OPERATIONAL" | "LEGACY")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_security_gate_timestamps_and_fields() {
        assert!(parse_rfc3339("2026-12-08T08:00:00+07:00").is_some());
        assert!(parse_rfc3339("2026-12-08T01:00:00.123Z").is_some());
        assert!(parse_rfc3339("not-a-timestamp").is_none());
        assert!(parse_rfc3339("2026-02-30T08:00:00Z").is_none());

        assert!(valid_destination("Rumah sakit"));
        assert!(!valid_destination("   "));
        assert!(valid_reason("Koreksi jam keluar aktual"));
        assert!(!valid_reason(""));
        assert!(valid_state_filter("OUT"));
        assert!(valid_state_filter("OVERDUE"));
        assert!(!valid_state_filter("INVALID"));
    }
}

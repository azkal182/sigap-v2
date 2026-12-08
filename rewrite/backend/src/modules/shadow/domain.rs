pub fn valid_domain(value: &str) -> bool {
    let bytes = value.as_bytes();
    (2..=41).contains(&bytes.len())
        && bytes[0].is_ascii_lowercase()
        && bytes
            .iter()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'_')
}

pub fn valid_event_type(value: &str) -> bool {
    let bytes = value.as_bytes();
    (2..=80).contains(&bytes.len())
        && bytes[0].is_ascii_lowercase()
        && bytes
            .iter()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || *b == b'.' || *b == b'_')
}

pub fn valid_execution_status(value: &str) -> bool {
    matches!(value, "PENDING" | "PROCESSING" | "SUCCEEDED" | "FAILED")
}

pub fn valid_comparison_status(value: &str) -> bool {
    matches!(
        value,
        "MATCH" | "MISMATCH" | "UNCOMPARED" | "INTENTIONAL_DIFF"
    )
}

pub fn can_retry(status: &str) -> bool {
    status == "FAILED"
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_shadow_identifiers_and_retry_eligibility() {
        assert!(valid_domain("attendance"));
        assert!(valid_domain("academic_structure"));
        assert!(!valid_domain("A"));
        assert!(!valid_domain("Attendance"));
        assert!(!valid_domain("bad-domain"));

        assert!(valid_event_type("attendance.submit"));
        assert!(valid_event_type("attendance.correct_v1"));
        assert!(!valid_event_type("1bad"));
        assert!(!valid_event_type("x'; DROP TABLE"));

        assert!(valid_execution_status("PENDING"));
        assert!(valid_execution_status("FAILED"));
        assert!(!valid_execution_status("UNKNOWN"));

        assert!(valid_comparison_status("MATCH"));
        assert!(valid_comparison_status("INTENTIONAL_DIFF"));
        assert!(!valid_comparison_status("OK"));

        assert!(can_retry("FAILED"));
        assert!(!can_retry("PENDING"));
        assert!(!can_retry("PROCESSING"));
        assert!(!can_retry("SUCCEEDED"));
    }
}

use std::collections::HashSet;
use uuid::Uuid;

#[derive(Debug, PartialEq, Eq)]
pub enum ConflictDecision {
    Proceed,
    Preview,
    Stale,
}

/// A confirmation is valid only for the exact set currently found under lock.
/// Order is irrelevant; missing confirmation is not implicit approval.
pub fn conflict_decision(actual: &[Uuid], confirmed: Option<&[Uuid]>) -> ConflictDecision {
    match confirmed {
        None if actual.is_empty() => ConflictDecision::Proceed,
        None => ConflictDecision::Preview,
        Some(ids) => {
            let actual: HashSet<_> = actual.iter().collect();
            let confirmed: HashSet<_> = ids.iter().collect();
            if confirmed.len() == ids.len() && actual == confirmed {
                ConflictDecision::Proceed
            } else {
                ConflictDecision::Stale
            }
        }
    }
}

/// Times are operational Jakarta wall-clock times, within a single day.
pub fn valid_slot_interval(start: &str, end: &str) -> bool {
    fn valid_time(value: &str) -> bool {
        let b = value.as_bytes();
        b.len() == 5
            && b[2] == b':'
            && b[0].is_ascii_digit()
            && b[1].is_ascii_digit()
            && b[3].is_ascii_digit()
            && b[4].is_ascii_digit()
            && (b[0] - b'0') * 10 + (b[1] - b'0') < 24
            && (b[3] - b'0') * 10 + (b[4] - b'0') < 60
    }
    valid_time(start) && valid_time(end) && start < end
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn confirmation_requires_the_current_complete_set() {
        let a = Uuid::new_v4();
        let b = Uuid::new_v4();
        let c = Uuid::new_v4();
        assert_eq!(conflict_decision(&[], None), ConflictDecision::Proceed);
        assert_eq!(conflict_decision(&[a, b], None), ConflictDecision::Preview);
        assert_eq!(
            conflict_decision(&[a, b], Some(&[b, a])),
            ConflictDecision::Proceed
        );
        assert_eq!(
            conflict_decision(&[a, b], Some(&[a])),
            ConflictDecision::Stale
        );
        assert_eq!(
            conflict_decision(&[a, b], Some(&[a, c])),
            ConflictDecision::Stale
        );
        assert_eq!(conflict_decision(&[a], Some(&[])), ConflictDecision::Stale);
        assert_eq!(
            conflict_decision(&[a], Some(&[a, a])),
            ConflictDecision::Stale
        );
    }

    #[test]
    fn slot_interval_rejects_invalid_and_overnight_times() {
        assert!(valid_slot_interval("07:00", "08:30"));
        assert!(!valid_slot_interval("24:00", "25:00"));
        assert!(!valid_slot_interval("08:60", "09:00"));
        assert!(!valid_slot_interval("08:00", "08:00"));
        assert!(!valid_slot_interval("23:00", "01:00"));
        assert!(!valid_slot_interval("7:00", "08:00"));
    }
}

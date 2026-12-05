#![allow(dead_code)] // Used by V1 application when its contract is finalized.

use std::collections::HashSet;
use uuid::Uuid;

/// The four attendance statuses used by the legacy system.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum AttendanceStatus {
    Present,
    Sick,
    Permit,
    Absent,
}

impl AttendanceStatus {
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "PRESENT" => Some(Self::Present),
            "SICK" => Some(Self::Sick),
            "PERMIT" => Some(Self::Permit),
            "ABSENT" => Some(Self::Absent),
            _ => None,
        }
    }
}

/// Each student may occur only once in an attendance submission.
pub fn distinct_students(ids: &[Uuid]) -> bool {
    let mut seen = HashSet::with_capacity(ids.len());
    ids.iter().all(|id| seen.insert(id))
}

/// A submitted roster must be complete and match the current locked roster.
/// A missing status is never interpreted as present.
pub fn complete_roster(expected: &[Uuid], submitted: &[(Uuid, Option<AttendanceStatus>)]) -> bool {
    if expected.is_empty() || expected.len() != submitted.len() || !distinct_students(expected) {
        return false;
    }
    let submitted_ids: Vec<_> = submitted.iter().map(|(id, _)| *id).collect();
    distinct_students(&submitted_ids)
        && submitted.iter().all(|(_, status)| status.is_some())
        && expected.iter().copied().collect::<HashSet<_>>()
            == submitted_ids.into_iter().collect::<HashSet<_>>()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_statuses_are_explicit_and_unknown_values_are_rejected() {
        assert_eq!(
            AttendanceStatus::parse("PRESENT"),
            Some(AttendanceStatus::Present)
        );
        assert_eq!(
            AttendanceStatus::parse("SICK"),
            Some(AttendanceStatus::Sick)
        );
        assert_eq!(
            AttendanceStatus::parse("PERMIT"),
            Some(AttendanceStatus::Permit)
        );
        assert_eq!(
            AttendanceStatus::parse("ABSENT"),
            Some(AttendanceStatus::Absent)
        );
        assert_eq!(AttendanceStatus::parse(""), None);
        assert_eq!(AttendanceStatus::parse("present"), None);
    }

    #[test]
    fn duplicate_student_entries_are_not_silently_dropped() {
        let first = Uuid::new_v4();
        let second = Uuid::new_v4();
        assert!(distinct_students(&[first, second]));
        assert!(!distinct_students(&[first, second, first]));
    }

    #[test]
    fn complete_roster_requires_explicit_statuses_and_matching_students() {
        let first = Uuid::new_v4();
        let second = Uuid::new_v4();
        let third = Uuid::new_v4();
        assert!(complete_roster(
            &[first, second],
            &[
                (second, Some(AttendanceStatus::Permit)),
                (first, Some(AttendanceStatus::Present))
            ]
        ));
        assert!(!complete_roster(&[first], &[(first, None)]));
        assert!(!complete_roster(
            &[first, second],
            &[(first, Some(AttendanceStatus::Present))]
        ));
        assert!(!complete_roster(
            &[first],
            &[(third, Some(AttendanceStatus::Present))]
        ));
        assert!(!complete_roster(
            &[first, second],
            &[
                (first, Some(AttendanceStatus::Present)),
                (first, Some(AttendanceStatus::Absent))
            ]
        ));
        assert!(!complete_roster(&[], &[]));
    }
}

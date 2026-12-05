#![allow(dead_code)] // Wired into the isolated replay worker when V1 submit is ready.
use std::collections::BTreeMap;
use uuid::Uuid;

#[derive(Debug, PartialEq, Eq)]
pub enum Comparison {
    Match,
    Mismatch { differing_students: usize },
    Uncomparable,
}

/// Compare actual persisted statuses, not an input batch which may have been
/// partially skipped. Unknown coverage is never treated as a match.
pub fn compare_actual(
    legacy: Option<&[(Uuid, &str)]>,
    rewrite: Option<&[(Uuid, &str)]>,
) -> Comparison {
    let (Some(legacy), Some(rewrite)) = (legacy, rewrite) else {
        return Comparison::Uncomparable;
    };
    fn index<'a>(values: &[(Uuid, &'a str)]) -> Option<BTreeMap<Uuid, &'a str>> {
        let mut output = BTreeMap::new();
        for (id, status) in values {
            if super::domain::AttendanceStatus::parse(status).is_none()
                || output.insert(*id, *status).is_some()
            {
                return None;
            }
        }
        Some(output)
    }
    let (Some(a), Some(b)) = (index(legacy), index(rewrite)) else {
        return Comparison::Uncomparable;
    };
    let ids: std::collections::BTreeSet<_> = a.keys().chain(b.keys()).collect();
    let differing_students = ids.into_iter().filter(|id| a.get(id) != b.get(id)).count();
    if differing_students == 0 {
        Comparison::Match
    } else {
        Comparison::Mismatch { differing_students }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn compares_actual_effects_and_rejects_incomplete_coverage() {
        let a = Uuid::new_v4();
        let b = Uuid::new_v4();
        assert_eq!(compare_actual(None, Some(&[])), Comparison::Uncomparable);
        assert_eq!(
            compare_actual(Some(&[(a, "PRESENT")]), Some(&[(a, "PRESENT")])),
            Comparison::Match
        );
        assert_eq!(
            compare_actual(
                Some(&[(a, "PRESENT"), (b, "SICK")]),
                Some(&[(a, "PRESENT")])
            ),
            Comparison::Mismatch {
                differing_students: 1
            }
        );
        assert_eq!(
            compare_actual(
                Some(&[(a, "PRESENT"), (a, "ABSENT")]),
                Some(&[(a, "PRESENT")])
            ),
            Comparison::Uncomparable
        );
        assert_eq!(
            compare_actual(Some(&[(a, "UNKNOWN")]), Some(&[(a, "UNKNOWN")])),
            Comparison::Uncomparable
        );
    }
}

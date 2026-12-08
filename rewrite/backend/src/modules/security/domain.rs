use time::{Date, Month, OffsetDateTime, Time, UtcOffset};

pub fn parse_rfc3339(value: &str) -> Option<OffsetDateTime> {
    let s = value.trim();
    let bytes = s.as_bytes();
    if bytes.len() < 20
        || bytes[4] != b'-'
        || bytes[7] != b'-'
        || (bytes[10] != b'T' && bytes[10] != b't')
    {
        return None;
    }
    let year: i32 = s.get(0..4)?.parse().ok()?;
    let month: u8 = s.get(5..7)?.parse().ok()?;
    let day: u8 = s.get(8..10)?.parse().ok()?;
    let date = Date::from_calendar_date(year, Month::try_from(month).ok()?, day).ok()?;

    let rest = s.get(11..)?;
    let (time_part, offset) = if let Some(t) =
        rest.strip_suffix('Z').or_else(|| rest.strip_suffix('z'))
    {
        (t, UtcOffset::UTC)
    } else if rest.len() >= 14 {
        let sign_pos = rest.len() - 6;
        let sign_byte = *rest.as_bytes().get(sign_pos)?;
        if (sign_byte != b'+' && sign_byte != b'-') || *rest.as_bytes().get(sign_pos + 3)? != b':' {
            return None;
        }
        let oh: i8 = rest.get(sign_pos + 1..sign_pos + 3)?.parse().ok()?;
        let om: i8 = rest.get(sign_pos + 4..sign_pos + 6)?.parse().ok()?;
        let (h, m) = if sign_byte == b'-' {
            (-oh, -om)
        } else {
            (oh, om)
        };
        (rest.get(..sign_pos)?, UtcOffset::from_hms(h, m, 0).ok()?)
    } else {
        return None;
    };

    if time_part.len() < 8 || time_part.as_bytes()[2] != b':' || time_part.as_bytes()[5] != b':' {
        return None;
    }
    let hour: u8 = time_part.get(0..2)?.parse().ok()?;
    let minute: u8 = time_part.get(3..5)?.parse().ok()?;
    let second: u8 = time_part.get(6..8)?.parse().ok()?;
    let nano: u32 = if time_part.len() == 8 {
        0
    } else {
        let frac = time_part.get(8..)?.strip_prefix('.')?;
        if frac.is_empty() || frac.len() > 9 || !frac.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        let mut padded = frac.to_string();
        while padded.len() < 9 {
            padded.push('0');
        }
        padded.parse().ok()?
    };
    let time = Time::from_hms_nano(hour, minute, second, nano).ok()?;
    Some(OffsetDateTime::new_in_offset(date, time, offset))
}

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

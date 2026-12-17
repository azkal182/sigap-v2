use time::{Date, Month, OffsetDateTime, Time, UtcOffset};

/// Validates canonical ISO calendar date (`YYYY-MM-DD`) with positive year.
pub fn valid_business_date(value: &str) -> bool {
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
    year > 0
        && Month::try_from(month)
            .ok()
            .and_then(|m| Date::from_calendar_date(year, m, day).ok())
            .is_some()
}

/// Parses an RFC 3339 timestamp with `Z` or `±HH:MM` offset and optional subseconds.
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_business_dates_and_rfc3339_timestamps() {
        assert!(valid_business_date("2024-02-29"));
        assert!(!valid_business_date("2025-02-29"));
        assert!(!valid_business_date("2024-2-29"));
        assert!(!valid_business_date("0000-01-01"));

        assert!(parse_rfc3339("2026-12-08T08:00:00+07:00").is_some());
        assert!(parse_rfc3339("2026-12-08T01:00:00.123Z").is_some());
        assert!(parse_rfc3339("not-a-timestamp").is_none());
        assert!(parse_rfc3339("2026-02-30T08:00:00Z").is_none());
    }
}

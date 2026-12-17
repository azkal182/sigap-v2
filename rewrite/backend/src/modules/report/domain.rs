pub use crate::shared::time::valid_business_date as valid_iso_date;

pub fn valid_year_month(value: &str) -> bool {
    let b = value.as_bytes();
    if b.len() != 7 || b[4] != b'-' {
        return false;
    }
    let Ok(year) = value[0..4].parse::<i32>() else {
        return false;
    };
    let Ok(month) = value[5..7].parse::<u8>() else {
        return false;
    };
    (2000..=2100).contains(&year) && (1..=12).contains(&month)
}

pub fn target_status(days_studied: i64, target_days: i64) -> &'static str {
    let target = if target_days <= 0 { 180 } else { target_days };
    if days_studied >= target {
        "TELAT"
    } else if days_studied.saturating_mul(100) >= target.saturating_mul(70) {
        "WASPADA"
    } else {
        "AMAN"
    }
}

pub fn percent_1dp(part: i64, total: i64) -> f64 {
    if total <= 0 {
        0.0
    } else {
        ((part as f64 / total as f64) * 1000.0).round() / 10.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_year_month_and_target_status_thresholds() {
        assert!(valid_year_month("2026-12"));
        assert!(!valid_year_month("2026-13"));
        assert!(!valid_year_month("2026-00"));
        assert!(!valid_year_month("2026-1"));

        assert_eq!(target_status(0, 180), "AMAN");
        assert_eq!(target_status(125, 180), "AMAN");
        assert_eq!(target_status(126, 180), "WASPADA"); // 70% of 180
        assert_eq!(target_status(179, 180), "WASPADA");
        assert_eq!(target_status(180, 180), "TELAT");
        assert_eq!(target_status(220, 180), "TELAT");

        assert_eq!(percent_1dp(0, 0), 0.0);
        assert_eq!(percent_1dp(3, 4), 75.0);
    }
}

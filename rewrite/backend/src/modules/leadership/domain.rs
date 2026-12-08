use time::Date;

pub fn validate_group_name(raw: &str) -> Result<String, &'static str> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 200 {
        return Err("Nama kepengurusan harus 1 sampai 200 karakter.");
    }
    Ok(trimmed.to_string())
}

pub fn validate_optional_text(
    raw: Option<&str>,
    max_len: usize,
    err: &'static str,
) -> Result<Option<String>, &'static str> {
    match raw {
        None => Ok(None),
        Some(v) => {
            let t = v.trim();
            if t.is_empty() {
                Ok(None)
            } else if t.len() > max_len {
                Err(err)
            } else {
                Ok(Some(t.to_string()))
            }
        }
    }
}

pub fn parse_iso_date(raw: &str) -> Result<Date, &'static str> {
    let parts: Vec<&str> = raw.trim().split('-').collect();
    if parts.len() != 3 || parts[0].len() != 4 || parts[1].len() != 2 || parts[2].len() != 2 {
        return Err("Format tanggal harus YYYY-MM-DD.");
    }
    let year: i32 = parts[0]
        .parse()
        .map_err(|_| "Format tanggal harus YYYY-MM-DD.")?;
    let month_num: u8 = parts[1]
        .parse()
        .map_err(|_| "Format tanggal harus YYYY-MM-DD.")?;
    let day: u8 = parts[2]
        .parse()
        .map_err(|_| "Format tanggal harus YYYY-MM-DD.")?;
    let month = time::Month::try_from(month_num).map_err(|_| "Bulan tanggal tidak valid.")?;
    Date::from_calendar_date(year, month, day).map_err(|_| "Tanggal kalender tidak valid.")
}

pub fn validate_term(
    name: &str,
    start_date_str: &str,
    end_date_str: &str,
) -> Result<(String, Date, Date), &'static str> {
    let trimmed = name.trim();
    let parts: Vec<&str> = trimmed.split('-').collect();
    if parts.len() != 2 || parts[0].len() != 4 || parts[1].len() != 4 {
        return Err("Format nama periode harus YYYY-YYYY.");
    }
    let start_year: i32 = parts[0]
        .parse()
        .map_err(|_| "Format nama periode harus YYYY-YYYY.")?;
    let end_year: i32 = parts[1]
        .parse()
        .map_err(|_| "Format nama periode harus YYYY-MM-DD.")?;
    if end_year <= start_year {
        return Err("Tahun akhir periode harus lebih besar dari tahun mulai.");
    }
    let start_date = parse_iso_date(start_date_str)?;
    let end_date = parse_iso_date(end_date_str)?;
    if start_date.year() != start_year {
        return Err("Tahun tanggal mulai harus sesuai dengan tahun awal nama periode.");
    }
    if end_date.year() != end_year {
        return Err("Tahun tanggal selesai harus sesuai dengan tahun akhir nama periode.");
    }
    if end_date <= start_date {
        return Err("Tanggal selesai harus setelah tanggal mulai.");
    }
    Ok((trimmed.to_string(), start_date, end_date))
}

pub fn validate_role(raw: &str) -> Result<String, &'static str> {
    match raw.trim() {
        "CHAIRMAN" => Ok("CHAIRMAN".to_string()),
        "MEMBER" => Ok("MEMBER".to_string()),
        _ => Err("Peran pengurus harus CHAIRMAN atau MEMBER."),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_leadership_term_and_role_rules() {
        let (name, s, e) = validate_term("2025-2026", "2025-07-01", "2026-06-30").unwrap();
        assert_eq!(name, "2025-2026");
        assert_eq!(s.year(), 2025);
        assert_eq!(e.year(), 2026);

        assert!(validate_term("2026-2025", "2026-01-01", "2025-12-31").is_err());
        assert!(validate_term("2025-2026", "2024-07-01", "2026-06-30").is_err());
        assert!(validate_term("2025-2026", "2025-07-01", "2025-12-31").is_err());
        assert_eq!(validate_role("CHAIRMAN").unwrap(), "CHAIRMAN");
        assert_eq!(validate_role("MEMBER").unwrap(), "MEMBER");
        assert!(validate_role("ADMIN").is_err());
    }
}

use sha2::{Digest, Sha256};
use uuid::Uuid;

pub const ALLOWED_GROUP_SCOPES: &[&str] = &["PUTRA", "PUTRI"];
pub const ALLOWED_CLIENT_SCOPES: &[&str] = &[
    "students:read",
    "attendance:read",
    "progress:read",
    "permits:read",
];

pub fn generate_api_token() -> (String, String, Vec<u8>) {
    let a = Uuid::new_v4().simple().to_string();
    let b = Uuid::new_v4().simple().to_string();
    let raw = format!("sgp_{a}{b}");
    let prefix = raw[..12].to_string();
    let hash = hash_token(&raw);
    (raw, prefix, hash)
}

pub fn hash_token(raw: &str) -> Vec<u8> {
    Sha256::digest(raw.as_bytes()).to_vec()
}

pub fn valid_name(value: &str) -> bool {
    let t = value.trim();
    !t.is_empty() && t.len() <= 120
}

pub fn valid_channel(value: &str) -> bool {
    matches!(value, "TELEGRAM" | "WHATSAPP")
}

pub fn valid_recipient_group(value: &str) -> bool {
    matches!(value, "PUTRA" | "PUTRI" | "ALL")
}

pub fn valid_report_type(value: &str) -> bool {
    matches!(value, "DAILY_ATTENDANCE" | "MONTHLY_ACADEMIC")
}

pub fn mask_destination(dest: &str) -> String {
    let t = dest.trim();
    if t.len() <= 4 {
        return "****".to_string();
    }
    let tail = &t[t.len() - 4..];
    format!("****{tail}")
}

/// Escapes a CSV cell and neutralizes spreadsheet formula injection (=, +, -, @, tab, CR).
pub fn csv_cell(value: &str) -> String {
    let neutralized = if value.starts_with(['=', '+', '-', '@', '\t', '\r']) {
        format!("'{value}")
    } else {
        value.to_string()
    };
    let escaped = neutralized.replace('"', "\"\"");
    format!("\"{escaped}\"")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generates_hashed_tokens_masks_destinations_and_neutralizes_csv() {
        let (raw, prefix, hash) = generate_api_token();
        assert!(raw.starts_with("sgp_"));
        assert_eq!(prefix.len(), 12);
        assert_eq!(hash.len(), 32);
        assert_eq!(hash, hash_token(&raw));

        assert_eq!(mask_destination("6281234567890"), "****7890");
        assert_eq!(mask_destination("123"), "****");

        assert_eq!(csv_cell("=CMD()"), "\"'=CMD()\"");
        assert_eq!(csv_cell("Normal \"Text\""), "\"Normal \"\"Text\"\"\"");
    }
}

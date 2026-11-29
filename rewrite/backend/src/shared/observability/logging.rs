pub(crate) fn service_event(level: &str, environment: &str, event: &str, message: &str) {
    let timestamp = time::OffsetDateTime::now_utc()
        .format(&time::format_description::well_known::Rfc3339)
        .unwrap_or_default();
    eprintln!(
        "{}",
        serde_json::json!({
            "timestamp": timestamp, "level": level, "service": "sigap-backend",
            "version": env!("CARGO_PKG_VERSION"), "environment": environment,
            "event": event, "message": message
        })
    );
}

use std::time::Instant;

use axum::{
    extract::{MatchedPath, Request, State},
    http::HeaderValue,
    middleware::Next,
    response::Response,
};
use serde_json::json;
use uuid::Uuid;

use crate::app::AppState;

#[derive(Clone)]
pub(crate) struct RequestId(pub(crate) String);

fn trace_context(header: Option<&str>) -> (String, String, String) {
    let parent = header.filter(|value| {
        let b = value.as_bytes();
        b.len() == 55
            && &b[0..3] == b"00-"
            && b[35] == b'-'
            && b[52] == b'-'
            && b.iter().enumerate().all(|(i, c)| {
                [2, 35, 52].contains(&i) || c.is_ascii_digit() || (b'a'..=b'f').contains(c)
            })
            && b[3..35].iter().any(|c| *c != b'0')
            && b[36..52].iter().any(|c| *c != b'0')
    });
    let trace_id = parent
        .map(|v| v[3..35].to_owned())
        .unwrap_or_else(|| Uuid::new_v4().simple().to_string());
    let flags = parent
        .map(|v| v[53..55].to_owned())
        .unwrap_or_else(|| "00".to_owned());
    let span_id = Uuid::new_v4().simple().to_string()[..16].to_owned();
    (trace_id, span_id, flags)
}

pub(crate) async fn request_context(
    State(state): State<AppState>,
    mut req: Request,
    next: Next,
) -> Response {
    let (trace_id, span_id, flags) = trace_context(
        req.headers()
            .get("traceparent")
            .and_then(|v| v.to_str().ok()),
    );
    let request_id = req
        .headers()
        .get("x-request-id")
        .and_then(|v| v.to_str().ok())
        .filter(|s| Uuid::parse_str(s).is_ok())
        .map(str::to_owned)
        .unwrap_or_else(|| Uuid::new_v4().to_string());
    let method = match req.method().as_str() {
        "GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE" | "OPTIONS" => req.method().as_str(),
        _ => "OTHER",
    }
    .to_owned();
    let route = req
        .extensions()
        .get::<MatchedPath>()
        .map(|p| p.as_str())
        .unwrap_or("unmatched")
        .to_owned();
    req.extensions_mut().insert(RequestId(request_id.clone()));
    let started = Instant::now();
    let mut response = next.run(req).await;
    if let Ok(value) = HeaderValue::from_str(&request_id) {
        response.headers_mut().insert("x-request-id", value);
    }
    if let Ok(value) = HeaderValue::from_str(&format!("00-{trace_id}-{span_id}-{flags}")) {
        response.headers_mut().insert("traceparent", value);
    }
    let timestamp = time::OffsetDateTime::now_utc()
        .format(&time::format_description::well_known::Rfc3339)
        .unwrap_or_default();
    let outcome = if response.status().is_server_error() {
        "failure"
    } else if response.status().is_client_error() {
        "rejected"
    } else {
        "success"
    };
    let elapsed = started.elapsed();
    state
        .metrics
        .record(elapsed, response.status().is_server_error());
    eprintln!(
        "{}",
        json!({"timestamp":timestamp,"level":"INFO","service":"sigap-backend","version":env!("CARGO_PKG_VERSION"),"environment":state.environment.as_ref(),"event":"http.request.completed","message":"HTTP request completed","outcome":outcome,"request_id":request_id,"trace_id":trace_id,"span_id":span_id,"http_method":method,"http_route":route,"http_status":response.status().as_u16(),"duration_ms":elapsed.as_millis()})
    );
    response
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn trace_context_accepts_valid_and_replaces_untrusted_values() {
        let (trace, span, flags) = trace_context(Some(
            "00-11111111111111111111111111111111-2222222222222222-01",
        ));
        assert_eq!(trace, "11111111111111111111111111111111");
        assert_ne!(span, "2222222222222222");
        assert_eq!(flags, "01");
        for invalid in [
            "00-00000000000000000000000000000000-2222222222222222-01",
            "00-11111111111111111111111111111111-0000000000000000-01",
            "invalid",
            "00-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA-2222222222222222-01",
        ] {
            let (trace, _, flags) = trace_context(Some(invalid));
            assert_ne!(trace, "00000000000000000000000000000000");
            assert_eq!(flags, "00");
        }
    }
}

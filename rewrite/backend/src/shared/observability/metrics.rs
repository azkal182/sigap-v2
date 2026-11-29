use std::{sync::Mutex, time::Duration};

const BUCKETS: [f64; 5] = [0.005, 0.025, 0.1, 0.5, 2.0];

#[derive(Default)]
struct Snapshot {
    requests: u64,
    errors: u64,
    micros: u128,
    buckets: [u64; 5],
}

#[derive(Default)]
pub struct Metrics(Mutex<Snapshot>);

impl Metrics {
    pub fn record(&self, duration: Duration, server_error: bool) {
        let Ok(mut stats) = self.0.lock() else { return };
        stats.requests += 1;
        stats.errors += u64::from(server_error);
        stats.micros += duration.as_micros();
        for (index, bound) in BUCKETS.iter().enumerate() {
            if duration.as_secs_f64() <= *bound {
                stats.buckets[index] += 1;
            }
        }
    }

    pub fn render(&self) -> Option<String> {
        let stats = self.0.lock().ok()?;
        let mut result = format!(
            "# TYPE http_server_requests_total counter\nhttp_server_requests_total {}\n# TYPE http_server_errors_total counter\nhttp_server_errors_total {}\n# TYPE http_server_request_duration_seconds histogram\n",
            stats.requests, stats.errors
        );
        for (index, bound) in BUCKETS.iter().enumerate() {
            result.push_str(&format!(
                "http_server_request_duration_seconds_bucket{{le=\"{bound}\"}} {}\n",
                stats.buckets[index]
            ));
        }
        result.push_str(&format!("http_server_request_duration_seconds_bucket{{le=\"+Inf\"}} {}\nhttp_server_request_duration_seconds_sum {}\nhttp_server_request_duration_seconds_count {}\n", stats.requests, stats.micros as f64 / 1_000_000.0, stats.requests));
        Some(result)
    }
}

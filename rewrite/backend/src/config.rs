use std::{env, net::SocketAddr, time::Duration};

use sqlx::{PgPool, postgres::PgPoolOptions};

pub struct Config {
    pub address: SocketAddr,
    pub pool: PgPool,
    pub environment: String,
    pub metrics_token: Option<String>,
    pub web_origin: Option<String>,
    pub member_source: Option<crate::modules::student::member_source::MemberSource>,
}

impl Config {
    pub fn from_env() -> Result<Self, &'static str> {
        let environment = env::var("SIGAP_ENV").map_err(|_| "SIGAP_ENV is required")?;
        if !matches!(environment.as_str(), "local" | "test" | "production") {
            return Err("SIGAP_ENV must be local, test or production");
        }
        let address = env::var("SIGAP_BIND_ADDRESS")
            .unwrap_or_else(|_| "127.0.0.1:3001".to_owned())
            .parse()
            .map_err(|_| "SIGAP_BIND_ADDRESS must be a socket address")?;
        let database_url =
            env::var("SIGAP_DATABASE_URL").map_err(|_| "SIGAP_DATABASE_URL is required")?;
        if !database_url.starts_with("postgres://") && !database_url.starts_with("postgresql://") {
            return Err("SIGAP_DATABASE_URL must be a PostgreSQL URL");
        }
        let pool = PgPoolOptions::new()
            .max_connections(5)
            .acquire_timeout(Duration::from_secs(2))
            .connect_lazy(&database_url)
            .map_err(|_| "SIGAP_DATABASE_URL is invalid")?;
        let metrics_token = env::var("SIGAP_METRICS_TOKEN").ok();
        if metrics_token.as_ref().is_some_and(|token| {
            token.len() < 32
                || token.len() > 128
                || !token
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
        }) {
            return Err(
                "SIGAP_METRICS_TOKEN must contain 32-128 ASCII letters, numbers, hyphens or underscores",
            );
        }
        let web_origin = env::var("SIGAP_WEB_ORIGIN").ok();
        if let Some(origin) = &web_origin {
            let uri: axum::http::Uri = origin
                .parse()
                .map_err(|_| "SIGAP_WEB_ORIGIN must be an origin")?;
            let scheme = uri.scheme_str().unwrap_or("");
            if !matches!(scheme, "http" | "https")
                || uri.authority().is_none()
                || uri.path() != "/"
                || uri.query().is_some()
                || origin.ends_with('/')
                || (environment == "production" && scheme != "https")
            {
                return Err(
                    "SIGAP_WEB_ORIGIN must be an origin without a path; production requires HTTPS",
                );
            }
        }
        let member_base = env::var("SIGAP_MEMBER_API_BASE_URL").ok();
        let member_key = env::var("SIGAP_MEMBER_API_KEY").ok();
        let member_source = match (member_base, member_key) {
            (None, None) => None,
            (Some(base), Some(key)) => {
                Some(crate::modules::student::member_source::MemberSource::new(
                    &base,
                    key,
                    &environment,
                )?)
            }
            _ => return Err("Member API configuration is incomplete"),
        };
        Ok(Self {
            address,
            pool,
            environment,
            metrics_token,
            web_origin,
            member_source,
        })
    }
}

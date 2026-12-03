use super::application::Member;
use serde::Deserialize;
use std::time::Duration;

#[derive(Clone)]
pub(crate) struct MemberSource {
    client: reqwest::Client,
    base: reqwest::Url,
    key: String,
}
#[derive(Deserialize)]
struct Payload {
    success: Option<bool>,
    items: Option<Vec<Member>>,
    data: Option<Nested>,
}
#[derive(Deserialize)]
struct Nested {
    items: Option<Vec<Member>>,
}
impl MemberSource {
    pub fn new(base: &str, key: String, environment: &str) -> Result<Self, &'static str> {
        let mut base = reqwest::Url::parse(base).map_err(|_| "Invalid member API URL")?;
        if !matches!(base.scheme(), "https" | "http")
            || base.host_str().is_none()
            || !base.username().is_empty()
            || base.password().is_some()
            || base.query().is_some()
            || base.fragment().is_some()
            || (environment == "production" && base.scheme() != "https")
            || key.is_empty()
            || reqwest::header::HeaderValue::from_str(&key).is_err()
        {
            return Err("Invalid member API configuration");
        }
        if !base.path().ends_with('/') {
            let path = format!("{}/", base.path());
            base.set_path(&path);
        }
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(2))
            .timeout(Duration::from_secs(5))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .map_err(|_| "Invalid member API configuration")?;
        Ok(Self { client, base, key })
    }
    pub async fn search(&self, query: &str) -> Result<Vec<Member>, ()> {
        let url = self.base.join("anggota").map_err(|_| ())?;
        let mut response = self
            .client
            .get(url)
            .header("x-api-key", &self.key)
            .query(&[("search", query)])
            .send()
            .await
            .map_err(|_| ())?;
        if !response.status().is_success() {
            return Err(());
        }
        let mut bytes = Vec::new();
        while let Some(chunk) = response.chunk().await.map_err(|_| ())? {
            if bytes.len() + chunk.len() > 1_048_576 {
                return Err(());
            }
            bytes.extend_from_slice(&chunk);
        }
        let payload: Payload = serde_json::from_slice(&bytes).map_err(|_| ())?;
        if payload.success == Some(false) {
            return Err(());
        }
        let items = payload
            .items
            .or_else(|| payload.data.and_then(|d| d.items))
            .ok_or(())?;
        if items.len() > 1000 {
            return Err(());
        }
        Ok(items)
    }
}

impl super::application::MemberDirectory for MemberSource {
    async fn search(&self, query: &str) -> Result<Vec<Member>, ()> {
        MemberSource::search(self, query).await
    }
}

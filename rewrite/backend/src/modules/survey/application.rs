use super::domain;
use serde::Deserialize;
use serde_json::Value;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreatePeriodInput {
    pub name: String,
    pub starts_at: Option<String>,
    pub ends_at: Option<String>,
    pub template: Value,
}

pub struct ValidatedCreatePeriod {
    pub name: String,
    pub starts_at: Option<String>,
    pub ends_at: Option<String>,
    pub template: Value,
}

pub fn validate_create_period(
    input: CreatePeriodInput,
) -> Result<ValidatedCreatePeriod, &'static str> {
    let name = domain::validate_period_name(&input.name)?;
    domain::validate_template(&input.template)?;
    let starts_at = input
        .starts_at
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);
    let ends_at = input
        .ends_at
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToOwned::to_owned);
    Ok(ValidatedCreatePeriod {
        name,
        starts_at,
        ends_at,
        template: input.template,
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PublicLookupQuery {
    pub nis: String,
}

pub fn validate_nis(raw: &str) -> Result<String, &'static str> {
    let t = raw.trim();
    if t.is_empty() || t.len() > 64 {
        return Err("NIS santri wajib diisi (maks 64 karakter).");
    }
    Ok(t.to_string())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PublicSubmitInput {
    pub nis: String,
    pub answers: Value,
}

pub struct ValidatedPublicSubmit {
    pub nis: String,
    pub answers: Value,
}

pub fn validate_public_submit(
    input: PublicSubmitInput,
) -> Result<ValidatedPublicSubmit, &'static str> {
    let nis = validate_nis(&input.nis)?;
    if !input.answers.is_object() {
        return Err("Jawaban survei harus berupa objek JSON.");
    }
    Ok(ValidatedPublicSubmit {
        nis,
        answers: input.answers,
    })
}

use super::domain;
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateApiClientInput {
    pub name: String,
    pub group_scopes: Vec<String>,
    pub scopes: Vec<String>,
}

impl CreateApiClientInput {
    pub fn valid(&self) -> bool {
        if !domain::valid_name(&self.name) || self.group_scopes.is_empty() || self.scopes.is_empty()
        {
            return false;
        }
        self.group_scopes
            .iter()
            .all(|g| domain::ALLOWED_GROUP_SCOPES.contains(&g.as_str()))
            && self
                .scopes
                .iter()
                .all(|s| domain::ALLOWED_CLIENT_SCOPES.contains(&s.as_str()))
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateRecipientInput {
    pub name: String,
    pub channel: String,
    pub destination: String,
    pub group_scope: String,
}

impl CreateRecipientInput {
    pub fn valid(&self) -> bool {
        domain::valid_name(&self.name)
            && domain::valid_channel(&self.channel)
            && domain::valid_name(&self.destination)
            && domain::valid_recipient_group(&self.group_scope)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ToggleRecipientInput {
    pub active: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DispatchReportInput {
    pub report_type: String,
    pub channel: Option<String>,
}

impl DispatchReportInput {
    pub fn valid(&self) -> bool {
        domain::valid_report_type(&self.report_type)
            && self.channel.as_deref().is_none_or(domain::valid_channel)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_v6b_inputs() {
        let client = CreateApiClientInput {
            name: "Mobile App".into(),
            group_scopes: vec!["PUTRA".into()],
            scopes: vec!["students:read".into(), "attendance:read".into()],
        };
        assert!(client.valid());

        let bad_client = CreateApiClientInput {
            scopes: vec!["admin:all".into()],
            ..client
        };
        assert!(!bad_client.valid());

        let rec = CreateRecipientInput {
            name: "Admin Laporan".into(),
            channel: "WHATSAPP".into(),
            destination: "6281234567890".into(),
            group_scope: "ALL".into(),
        };
        assert!(rec.valid());
    }
}

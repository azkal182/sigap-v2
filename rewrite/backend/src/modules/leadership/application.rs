use super::domain;
use serde::Deserialize;
use uuid::Uuid;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GroupInput {
    pub name: String,
    pub description: Option<String>,
}

pub struct ValidatedGroup {
    pub name: String,
    pub description: Option<String>,
}

pub fn validate_group(input: GroupInput) -> Result<ValidatedGroup, &'static str> {
    let name = domain::validate_group_name(&input.name)?;
    let description = domain::validate_optional_text(
        input.description.as_deref(),
        1000,
        "Deskripsi kepengurusan maksimal 1000 karakter.",
    )?;
    Ok(ValidatedGroup { name, description })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TermInput {
    pub name: String,
    pub start_date: String,
    pub end_date: String,
}

pub struct ValidatedTerm {
    pub name: String,
    pub start_date: String,
    pub end_date: String,
}

pub fn validate_term(input: TermInput) -> Result<ValidatedTerm, &'static str> {
    let (name, start_date, end_date) =
        domain::validate_term(&input.name, &input.start_date, &input.end_date)?;
    Ok(ValidatedTerm {
        name,
        start_date: start_date.to_string(),
        end_date: end_date.to_string(),
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AssignmentQuery {
    pub term_id: Option<String>,
    pub group_id: Option<String>,
    pub role: Option<String>,
    pub search: Option<String>,
    pub page: Option<i64>,
    pub limit: Option<i64>,
}

pub struct ValidatedAssignmentQuery {
    pub term_id: Option<Uuid>,
    pub group_id: Option<Uuid>,
    pub role: Option<String>,
    pub search: Option<String>,
    pub page: i64,
    pub limit: i64,
    pub offset: i64,
}

pub fn validate_assignment_query(
    q: AssignmentQuery,
) -> Result<ValidatedAssignmentQuery, &'static str> {
    let term_id = match q
        .term_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(raw) => Some(Uuid::parse_str(raw).map_err(|_| "termId harus berupa UUID.")?),
        None => None,
    };
    let group_id = match q
        .group_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(raw) => Some(Uuid::parse_str(raw).map_err(|_| "groupId harus berupa UUID.")?),
        None => None,
    };
    let role = match q.role.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => Some(domain::validate_role(raw)?),
        None => None,
    };
    let search = q
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| {
            if s.len() > 120 {
                Err("Kata pencarian maksimal 120 karakter.")
            } else {
                Ok(s.to_string())
            }
        })
        .transpose()?;
    let page = q.page.unwrap_or(1);
    let limit = q.limit.unwrap_or(50);
    if page < 1 {
        return Err("Halaman minimal 1.");
    }
    if !(1..=100).contains(&limit) {
        return Err("Batas data harus antara 1 sampai 100.");
    }
    let offset = (page - 1)
        .checked_mul(limit)
        .ok_or("Rentang halaman terlalu besar.")?;
    Ok(ValidatedAssignmentQuery {
        term_id,
        group_id,
        role,
        search,
        page,
        limit,
        offset,
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CreateAssignmentInput {
    pub group_id: Uuid,
    pub term_id: Uuid,
    pub student_id: Uuid,
    pub role: String,
    pub notes: Option<String>,
}

pub struct ValidatedCreateAssignment {
    pub group_id: Uuid,
    pub term_id: Uuid,
    pub student_id: Uuid,
    pub role: String,
    pub notes: Option<String>,
}

pub fn validate_create_assignment(
    input: CreateAssignmentInput,
) -> Result<ValidatedCreateAssignment, &'static str> {
    let role = domain::validate_role(&input.role)?;
    let notes = domain::validate_optional_text(
        input.notes.as_deref(),
        1000,
        "Catatan penugasan maksimal 1000 karakter.",
    )?;
    Ok(ValidatedCreateAssignment {
        group_id: input.group_id,
        term_id: input.term_id,
        student_id: input.student_id,
        role,
        notes,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_v6c1_inputs() {
        let g = validate_group(GroupInput {
            name: "  Keamanan Putra  ".into(),
            description: Some("Bidang keamanan".into()),
        })
        .unwrap();
        assert_eq!(g.name, "Keamanan Putra");

        let q = validate_assignment_query(AssignmentQuery {
            term_id: None,
            group_id: None,
            role: Some("CHAIRMAN".into()),
            search: Some("Ahmad".into()),
            page: Some(2),
            limit: Some(20),
        })
        .unwrap();
        assert_eq!(q.offset, 20);
        assert_eq!(q.role.as_deref(), Some("CHAIRMAN"));
    }
}

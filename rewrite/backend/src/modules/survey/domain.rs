use serde_json::{Value, json};
use std::collections::HashSet;

pub fn validate_period_name(raw: &str) -> Result<String, &'static str> {
    let t = raw.trim();
    if t.is_empty() || t.len() > 200 {
        return Err("Nama periode survei harus 1 sampai 200 karakter.");
    }
    Ok(t.to_string())
}

pub fn validate_template(tpl: &Value) -> Result<(), &'static str> {
    let Some(obj) = tpl.as_object() else {
        return Err("Template survei harus berupa objek JSON.");
    };
    let version = obj.get("version").and_then(Value::as_i64).unwrap_or(0);
    if version < 1 {
        return Err("Template survei wajib memiliki version >= 1.");
    }
    let title = obj
        .get("title")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if title.is_empty() || title.len() > 200 {
        return Err("Judul template survei wajib diisi (maks 200 karakter).");
    }
    let Some(fields) = obj.get("fields").and_then(Value::as_array) else {
        return Err("Template survei wajib memiliki daftar fields.");
    };
    if fields.is_empty() || fields.len() > 50 {
        return Err("Template survei harus memiliki 1 sampai 50 field.");
    }
    let mut keys = HashSet::new();
    for f in fields {
        let Some(fo) = f.as_object() else {
            return Err("Setiap field template harus berupa objek.");
        };
        let key = fo
            .get("key")
            .and_then(Value::as_str)
            .map(str::trim)
            .unwrap_or("");
        let label = fo
            .get("label")
            .and_then(Value::as_str)
            .map(str::trim)
            .unwrap_or("");
        let ftype = fo.get("type").and_then(Value::as_str).unwrap_or("");
        if key.is_empty() || key.len() > 80 || label.is_empty() || label.len() > 200 {
            return Err("Key dan label field survei wajib valid.");
        }
        if !keys.insert(key.to_string()) {
            return Err("Key field survei tidak boleh duplikat.");
        }
        if !matches!(ftype, "rating_5" | "nps_11" | "text_long") {
            return Err(
                "Tipe field survei harus rating_5, nps_11, atau text_long (lampiran file dikecualikan).",
            );
        }
    }
    Ok(())
}

pub fn validate_and_score_answers(
    tpl: &Value,
    answers: &Value,
) -> Result<(Option<f64>, Option<i32>), &'static str> {
    let Some(ans_obj) = answers.as_object() else {
        return Err("Jawaban survei harus berupa objek JSON.");
    };
    let Some(fields) = tpl.get("fields").and_then(Value::as_array) else {
        return Err("Template periode tidak valid.");
    };

    let mut rating_sum: f64 = 0.0;
    let mut rating_count: usize = 0;
    let mut nps_val: Option<i32> = None;

    for f in fields {
        let key = f.get("key").and_then(Value::as_str).unwrap_or("");
        let ftype = f.get("type").and_then(Value::as_str).unwrap_or("");
        let required = f.get("required").and_then(Value::as_bool).unwrap_or(false);
        let val = ans_obj.get(key).filter(|v| !v.is_null());

        if val.is_none() {
            if required {
                return Err("Semua pertanyaan wajib pada survei harus diisi.");
            }
            continue;
        }
        let val = val.expect("checked some");

        match ftype {
            "rating_5" => {
                let Some(n) = val.as_i64() else {
                    return Err("Nilai rating harus bilangan bulat 1 sampai 5.");
                };
                if !(1..=5).contains(&n) {
                    return Err("Nilai rating harus antara 1 sampai 5.");
                }
                rating_sum += n as f64;
                rating_count += 1;

                if let Some(comment) = f.get("comment").and_then(Value::as_object)
                    && comment
                        .get("enabled")
                        .and_then(Value::as_bool)
                        .unwrap_or(false)
                    && let Some(ckey) = comment.get("key").and_then(Value::as_str)
                {
                    let creq = comment
                        .get("required")
                        .and_then(Value::as_bool)
                        .unwrap_or(false);
                    let triggered = comment
                        .get("showWhenRatingLTE")
                        .and_then(Value::as_i64)
                        .is_none_or(|lte| n <= lte);
                    let cval = ans_obj
                        .get(ckey)
                        .and_then(Value::as_str)
                        .map(str::trim)
                        .unwrap_or("");
                    if creq && triggered && cval.is_empty() {
                        return Err("Komentar wajib diisi untuk pertanyaan rating terkait.");
                    }
                    if cval.len() > 2000 {
                        return Err("Komentar maksimal 2000 karakter.");
                    }
                }
            }
            "nps_11" => {
                let Some(n) = val.as_i64() else {
                    return Err("Nilai NPS harus bilangan bulat 0 sampai 10.");
                };
                if !(0..=10).contains(&n) {
                    return Err("Nilai NPS harus antara 0 sampai 10.");
                }
                if nps_val.is_none() {
                    nps_val = Some(n as i32);
                }
            }
            "text_long" => {
                let Some(s) = val.as_str() else {
                    return Err("Jawaban teks harus berupa string.");
                };
                if required && s.trim().is_empty() {
                    return Err("Jawaban teks wajib diisi.");
                }
                if s.len() > 5000 {
                    return Err("Jawaban teks maksimal 5000 karakter.");
                }
            }
            "file" if !val.is_object() => {
                return Err("Metadata file harus berupa objek.");
            }
            _ => {}
        }
    }

    let avg_score = if rating_count > 0 {
        Some(((rating_sum / rating_count as f64) * 100.0).round() / 100.0)
    } else {
        None
    };

    Ok((avg_score, nps_val))
}

pub struct StoredResponse {
    pub id: String,
    pub student_nis: String,
    pub student_name: String,
    pub dormitory_name: Option<String>,
    pub answers: Value,
    pub avg_score: Option<f64>,
    pub source: String,
    pub created_at: String,
}

pub fn compute_period_stats(tpl: &Value, responses: &[StoredResponse]) -> Value {
    let fields = tpl
        .get("fields")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();

    let mut rating_fields = Vec::new();
    let mut nps_fields = Vec::new();
    let mut comments = Vec::new();

    let mut all_rating_sum = 0.0_f64;
    let mut all_rating_count = 0_usize;

    for f in &fields {
        let key = f.get("key").and_then(Value::as_str).unwrap_or("");
        let label = f.get("label").and_then(Value::as_str).unwrap_or(key);
        let ftype = f.get("type").and_then(Value::as_str).unwrap_or("");

        match ftype {
            "rating_5" => {
                // Per user decision: average is computed over respondents who actually answered this field!
                let mut sum = 0.0_f64;
                let mut count = 0_usize;
                let mut dist = [0_i64; 5];
                for r in responses {
                    if let Some(n) = r.answers.get(key).and_then(Value::as_i64)
                        && (1..=5).contains(&n)
                    {
                        sum += n as f64;
                        count += 1;
                        dist[(n - 1) as usize] += 1;
                        all_rating_sum += n as f64;
                        all_rating_count += 1;
                    }
                    if let Some(comment) = f.get("comment").and_then(Value::as_object)
                        && comment
                            .get("enabled")
                            .and_then(Value::as_bool)
                            .unwrap_or(false)
                        && let Some(ckey) = comment.get("key").and_then(Value::as_str)
                        && let Some(text) = r.answers.get(ckey).and_then(Value::as_str)
                    {
                        let t = text.trim();
                        if !t.is_empty() {
                            comments.push(json!({
                                "responseId": r.id,
                                "fieldKey": ckey,
                                "fieldLabel": comment.get("label").and_then(Value::as_str).unwrap_or(label),
                                "studentNis": r.student_nis,
                                "studentName": r.student_name,
                                "dormitoryName": r.dormitory_name,
                                "text": t,
                                "source": r.source,
                                "createdAt": r.created_at
                            }));
                        }
                    }
                }
                let avg = if count > 0 {
                    Some(((sum / count as f64) * 100.0).round() / 100.0)
                } else {
                    None
                };
                rating_fields.push(json!({
                    "key": key,
                    "label": label,
                    "answeredCount": count,
                    "average": avg,
                    "distribution": {
                        "1": dist[0], "2": dist[1], "3": dist[2], "4": dist[3], "5": dist[4]
                    }
                }));
            }
            "nps_11" => {
                let mut promoters = 0_i64;
                let mut passives = 0_i64;
                let mut detractors = 0_i64;
                for r in responses {
                    if let Some(n) = r.answers.get(key).and_then(Value::as_i64)
                        && (0..=10).contains(&n)
                    {
                        if n >= 9 {
                            promoters += 1;
                        } else if n >= 7 {
                            passives += 1;
                        } else {
                            detractors += 1;
                        }
                    }
                }
                let answered = promoters + passives + detractors;
                let nps_score = if answered > 0 {
                    Some(
                        (((promoters - detractors) as f64 / answered as f64) * 100.0).round()
                            as i64,
                    )
                } else {
                    None
                };
                nps_fields.push(json!({
                    "key": key,
                    "label": label,
                    "answeredCount": answered,
                    "promoters": promoters,
                    "passives": passives,
                    "detractors": detractors,
                    "npsScore": nps_score
                }));
            }
            "text_long" => {
                for r in responses {
                    if let Some(text) = r.answers.get(key).and_then(Value::as_str) {
                        let t = text.trim();
                        if !t.is_empty() {
                            comments.push(json!({
                                "responseId": r.id,
                                "fieldKey": key,
                                "fieldLabel": label,
                                "studentNis": r.student_nis,
                                "studentName": r.student_name,
                                "dormitoryName": r.dormitory_name,
                                "text": t,
                                "source": r.source,
                                "createdAt": r.created_at
                            }));
                        }
                    }
                }
            }
            _ => {}
        }
    }

    let legacy_scores: Vec<f64> = responses.iter().filter_map(|r| r.avg_score).collect();
    let stored_avg_mean = if !legacy_scores.is_empty() {
        let sum: f64 = legacy_scores.iter().sum();
        Some(((sum / legacy_scores.len() as f64) * 100.0).round() / 100.0)
    } else {
        None
    };
    let overall_rating_mean = if all_rating_count > 0 {
        Some(((all_rating_sum / all_rating_count as f64) * 100.0).round() / 100.0)
    } else {
        None
    };

    json!({
        "totalResponses": responses.len(),
        "overallRatingMean": overall_rating_mean,
        "storedAvgScoreMean": stored_avg_mean,
        "ratingFields": rating_fields,
        "npsFields": nps_fields,
        "comments": comments
    })
}

pub fn csv_cell(raw: &str) -> String {
    let cleaned = raw.replace(['\r', '\n'], " ");
    let trimmed = cleaned.trim_start();
    let neutralized = if trimmed.starts_with('=')
        || trimmed.starts_with('+')
        || trimmed.starts_with('-')
        || trimmed.starts_with('@')
    {
        format!("'{cleaned}")
    } else {
        cleaned
    };
    if neutralized.contains(',') || neutralized.contains('"') {
        format!("\"{}\"", neutralized.replace('"', "\"\""))
    } else {
        neutralized
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_optional_rating_average_from_answered_respondents_only() {
        let tpl = json!({
            "version": 1,
            "title": "Survei Evaluasi",
            "fields": [
                { "key": "q1", "label": "Kualitas", "type": "rating_5", "required": false },
                { "key": "nps", "label": "Rekomendasi", "type": "nps_11", "required": false }
            ]
        });
        assert!(validate_template(&tpl).is_ok());

        let (avg, nps) = validate_and_score_answers(&tpl, &json!({ "q1": 5, "nps": 9 })).unwrap();
        assert_eq!(avg, Some(5.0));
        assert_eq!(nps, Some(9));

        let rows = vec![
            StoredResponse {
                id: "1".into(),
                student_nis: "001".into(),
                student_name: "A".into(),
                dormitory_name: Some("Putra".into()),
                answers: json!({ "q1": 5, "nps": 10 }),
                avg_score: Some(5.0),
                source: "OPERATIONAL".into(),
                created_at: "2026-12-09T00:00:00Z".into(),
            },
            StoredResponse {
                id: "2".into(),
                student_nis: "002".into(),
                student_name: "B".into(),
                dormitory_name: Some("Putra".into()),
                answers: json!({}),
                avg_score: None,
                source: "OPERATIONAL".into(),
                created_at: "2026-12-09T00:00:00Z".into(),
            },
        ];
        let stats = compute_period_stats(&tpl, &rows);
        assert_eq!(stats["totalResponses"], 2);
        // Only 1 respondent answered q1 with 5, so average MUST be 5.0 (not 2.5!)
        assert_eq!(stats["ratingFields"][0]["answeredCount"], 1);
        assert_eq!(stats["ratingFields"][0]["average"], 5.0);
        assert_eq!(stats["npsFields"][0]["npsScore"], 100);
        assert_eq!(csv_cell("=HYPERLINK(1)"), "'=HYPERLINK(1)");

        // Conditional comment (showWhenRatingLTE + required=true):
        // rating <= 3 MUST require comment; rating > 3 MUST succeed without comment.
        let cond_tpl = json!({
            "version": 1,
            "title": "Survei Bersyarat",
            "fields": [
                {
                    "key": "q1",
                    "label": "Kualitas",
                    "type": "rating_5",
                    "required": true,
                    "comment": {
                        "enabled": true,
                        "key": "q1_note",
                        "label": "Alasan",
                        "required": true,
                        "showWhenRatingLTE": 3
                    }
                }
            ]
        });
        assert!(validate_and_score_answers(&cond_tpl, &json!({ "q1": 5 })).is_ok());
        assert!(validate_and_score_answers(&cond_tpl, &json!({ "q1": 3 })).is_err());
        assert!(
            validate_and_score_answers(
                &cond_tpl,
                &json!({ "q1": 3, "q1_note": "Perlu perbaikan" })
            )
            .is_ok()
        );
    }
}

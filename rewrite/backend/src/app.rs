use std::sync::Arc;

use axum::{Router, middleware, routing::get};
use sqlx::PgPool;

use crate::{
    modules::system::transport,
    shared::observability::{Metrics, request_context},
};

#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub(crate) academic_structure_repository: crate::modules::academic_structure::PgRepository,
    pub(crate) attendance_repository: crate::modules::attendance::PgRepository,
    pub(crate) teaching_repository: crate::modules::teaching::PgRepository,
    pub(crate) student_repository: crate::modules::student::PgRepository,
    pub(crate) admin_repository: crate::modules::identity::admin::PgRepository,
    pub(crate) own_access_repository: crate::modules::access::PgOwnAccess,
    pub environment: Arc<str>,
    pub metrics: Arc<Metrics>,
    pub metrics_token: Option<Arc<str>>,
    pub web_origin: Option<Arc<str>>,
    pub(crate) member_source: Option<crate::modules::student::member_source::MemberSource>,
}

pub fn router(state: AppState) -> Router {
    Router::new()
        .route(
            "/api/v1/admin/integrations/clients",
            get(crate::modules::integration::transport::list_clients),
        )
        .route(
            "/api/v1/admin/integrations/clients",
            axum::routing::post(crate::modules::integration::transport::create_client),
        )
        .route(
            "/api/v1/admin/integrations/clients/{id}/revoke",
            axum::routing::post(crate::modules::integration::transport::revoke_client),
        )
        .route(
            "/api/v1/integrations/students/by-nis/{nis}",
            get(crate::modules::integration::transport::lookup_by_nis),
        )
        .route(
            "/api/v1/integrations/students/by-member-id/{memberId}",
            get(crate::modules::integration::transport::lookup_by_member_id),
        )
        .route(
            "/api/v1/admin/integrations/recipients",
            get(crate::modules::integration::transport::list_recipients),
        )
        .route(
            "/api/v1/admin/integrations/recipients",
            axum::routing::post(crate::modules::integration::transport::create_recipient),
        )
        .route(
            "/api/v1/admin/integrations/recipients/{id}",
            axum::routing::patch(crate::modules::integration::transport::toggle_recipient),
        )
        .route(
            "/api/v1/admin/integrations/deliveries",
            get(crate::modules::integration::transport::list_deliveries),
        )
        .route(
            "/api/v1/admin/integrations/deliveries/dispatch",
            axum::routing::post(crate::modules::integration::transport::dispatch_report),
        )
        .route(
            "/api/v1/exports/students.csv",
            get(crate::modules::integration::transport::export_students_csv),
        )
        .route(
            "/api/v1/exports/classes.csv",
            get(crate::modules::integration::transport::export_classes_csv),
        )
        .route(
            "/api/v1/dashboard/summary",
            get(crate::modules::report::transport::dashboard_summary),
        )
        .route(
            "/api/v1/reports/attendance",
            get(crate::modules::report::transport::attendance),
        )
        .route(
            "/api/v1/reports/academic-progress",
            get(crate::modules::report::transport::academic_progress),
        )
        .route(
            "/api/v1/reports/homeroom",
            get(crate::modules::report::transport::homeroom),
        )
        .route(
            "/api/v1/reports/student-monthly/{id}/pdf",
            get(crate::modules::report::transport::student_monthly_pdf),
        )
        .route(
            "/api/v1/reports/homeroom/{id}/zip",
            get(crate::modules::report::transport::homeroom_zip),
        )
        .route(
            "/api/v1/exam-registrations/students/lookup",
            get(crate::modules::exam::transport::lookup_students),
        )
        .route(
            "/api/v1/exam-registrations/sks-versions/lookup",
            get(crate::modules::exam::transport::lookup_sks_versions),
        )
        .route(
            "/api/v1/exam-registrations",
            get(crate::modules::exam::transport::list),
        )
        .route(
            "/api/v1/exam-registrations",
            axum::routing::post(crate::modules::exam::transport::create),
        )
        .route(
            "/api/v1/exam-registrations/{id}/cancel",
            axum::routing::post(crate::modules::exam::transport::cancel),
        )
        .route(
            "/api/v1/exam-registrations/{id}/result",
            axum::routing::put(crate::modules::exam::transport::upsert_result),
        )
        .route(
            "/api/v1/students/{id}/academic-progress",
            get(crate::modules::exam::transport::student_progress),
        )
        .route(
            "/api/v1/health/students/lookup",
            get(crate::modules::health::transport::lookup_students),
        )
        .route(
            "/api/v1/health/visits",
            get(crate::modules::health::transport::list),
        )
        .route(
            "/api/v1/health/visits",
            axum::routing::post(crate::modules::health::transport::create),
        )
        .route(
            "/api/v1/health/visits/{id}/return",
            axum::routing::post(crate::modules::health::transport::record_return),
        )
        .route(
            "/api/v1/health/visits/{id}",
            axum::routing::patch(crate::modules::health::transport::correct),
        )
        .route(
            "/api/v1/security/students/lookup",
            get(crate::modules::security::transport::lookup_students),
        )
        .route(
            "/api/v1/security/gate-passes",
            get(crate::modules::security::transport::list),
        )
        .route(
            "/api/v1/security/gate-passes",
            axum::routing::post(crate::modules::security::transport::depart),
        )
        .route(
            "/api/v1/security/gate-passes/{id}/return",
            axum::routing::post(crate::modules::security::transport::record_return),
        )
        .route(
            "/api/v1/security/gate-passes/{id}/extend",
            axum::routing::post(crate::modules::security::transport::extend),
        )
        .route(
            "/api/v1/security/gate-passes/{id}",
            axum::routing::patch(crate::modules::security::transport::correct),
        )
        .route(
            "/api/v1/admin/shadow/summary",
            get(crate::modules::shadow::transport::summary),
        )
        .route(
            "/api/v1/admin/shadow/events",
            get(crate::modules::shadow::transport::list_events),
        )
        .route(
            "/api/v1/admin/shadow/events/{id}",
            get(crate::modules::shadow::transport::event_detail),
        )
        .route(
            "/api/v1/admin/shadow/events/{id}/retry",
            axum::routing::post(crate::modules::shadow::transport::retry_event),
        )
        .route(
            "/api/v1/admin/surveys/periods",
            get(crate::modules::survey::transport::list_periods),
        )
        .route(
            "/api/v1/admin/surveys/periods",
            axum::routing::post(crate::modules::survey::transport::create_period),
        )
        .route(
            "/api/v1/admin/surveys/periods/{id}/activate",
            axum::routing::post(crate::modules::survey::transport::activate_period),
        )
        .route(
            "/api/v1/admin/surveys/periods/{id}/stats",
            get(crate::modules::survey::transport::period_stats),
        )
        .route(
            "/api/v1/admin/surveys/periods/{id}/comments.csv",
            get(crate::modules::survey::transport::export_comments_csv),
        )
        .route(
            "/api/v1/public/surveys/active",
            get(crate::modules::survey::transport::public_active_period),
        )
        .route(
            "/api/v1/public/surveys/students/lookup",
            get(crate::modules::survey::transport::public_lookup_student),
        )
        .route(
            "/api/v1/public/surveys/{id}/responses",
            axum::routing::post(crate::modules::survey::transport::public_submit_response),
        )
        .route(
            "/api/v1/leadership/groups",
            get(crate::modules::leadership::transport::list_groups),
        )
        .route(
            "/api/v1/leadership/groups",
            axum::routing::post(crate::modules::leadership::transport::create_group),
        )
        .route(
            "/api/v1/leadership/groups/{id}",
            axum::routing::patch(crate::modules::leadership::transport::update_group),
        )
        .route(
            "/api/v1/leadership/terms",
            get(crate::modules::leadership::transport::list_terms),
        )
        .route(
            "/api/v1/leadership/terms",
            axum::routing::post(crate::modules::leadership::transport::create_term),
        )
        .route(
            "/api/v1/leadership/terms/{id}",
            axum::routing::patch(crate::modules::leadership::transport::update_term),
        )
        .route(
            "/api/v1/leadership/assignments",
            get(crate::modules::leadership::transport::list_assignments),
        )
        .route(
            "/api/v1/leadership/assignments",
            axum::routing::post(crate::modules::leadership::transport::create_assignment),
        )
        .route(
            "/api/v1/leadership/assignments/{id}",
            axum::routing::delete(crate::modules::leadership::transport::delete_assignment),
        )
        .route(
            "/api/v1/students/{id}/leadership-history",
            get(crate::modules::leadership::transport::student_leadership_history),
        )
        .route(
            "/api/v1/attendance/teachers",
            get(crate::modules::attendance::transport::teacher_list),
        )
        .route(
            "/api/v1/attendance/teachers/{id}",
            axum::routing::patch(crate::modules::attendance::transport::teacher_correct),
        )
        .route(
            "/api/v1/attendance/correction-records",
            get(crate::modules::attendance::transport::correction_list),
        )
        .route(
            "/api/v1/attendance/monitor",
            get(crate::modules::attendance::transport::monitor),
        )
        .route(
            "/api/v1/attendance/records/{id}",
            axum::routing::patch(crate::modules::attendance::transport::correct),
        )
        .route(
            "/api/v1/attendance/preview",
            get(crate::modules::attendance::transport::preview),
        )
        .route(
            "/api/v1/attendance",
            axum::routing::post(crate::modules::attendance::transport::submit),
        )
        .route(
            "/api/v1/students/{id}/attendance-history",
            get(crate::modules::student::transport::attendance_history),
        )
        .route(
            "/api/v1/schedules/reconciliation",
            get(crate::modules::teaching::transport::schedule_reconciliation),
        )
        .route(
            "/api/v1/teachers/{id}",
            get(crate::modules::teaching::transport::get_teacher),
        )
        .route(
            "/api/v1/schedule-slots/{id}",
            axum::routing::delete(crate::modules::teaching::transport::close_slot),
        )
        .route(
            "/api/v1/classes/{id}/homeroom",
            axum::routing::delete(crate::modules::teaching::transport::close_homeroom),
        )
        .route(
            "/api/v1/teachers/{id}/dormitories",
            axum::routing::put(crate::modules::teaching::transport::set_teacher_dormitories),
        )
        .route(
            "/api/v1/teachers/{id}/status",
            axum::routing::put(crate::modules::teaching::transport::set_teacher_status),
        )
        .route(
            "/api/v1/teachers/{id}",
            axum::routing::patch(crate::modules::teaching::transport::update_teacher),
        )
        .route(
            "/api/v1/schedules/{id}",
            axum::routing::delete(crate::modules::teaching::transport::close_schedule),
        )
        .route(
            "/api/v1/schedule-slots/{id}",
            axum::routing::put(crate::modules::teaching::transport::update_slot),
        )
        .route(
            "/api/v1/classes/{id}/homeroom",
            get(crate::modules::teaching::transport::get_homeroom),
        )
        .route(
            "/api/v1/classes/{id}/homeroom",
            axum::routing::put(crate::modules::teaching::transport::assign_homeroom),
        )
        .route(
            "/api/v1/teachers",
            axum::routing::post(crate::modules::teaching::transport::create_teacher),
        )
        .route(
            "/api/v1/teachers/{id}/substitute",
            get(crate::modules::teaching::transport::get_substitute),
        )
        .route(
            "/api/v1/teachers/{id}/substitute",
            axum::routing::put(crate::modules::teaching::transport::assign_substitute),
        )
        .route(
            "/api/v1/schedule-slots",
            get(crate::modules::teaching::transport::list_slots),
        )
        .route(
            "/api/v1/schedule-slots",
            axum::routing::post(crate::modules::teaching::transport::create_slot),
        )
        .route(
            "/api/v1/schedules",
            get(crate::modules::teaching::transport::list_schedules),
        )
        .route(
            "/api/v1/schedules",
            axum::routing::post(crate::modules::teaching::transport::create_schedule),
        )
        .route(
            "/api/v1/teachers",
            get(crate::modules::teaching::transport::list_teachers),
        )
        .route(
            "/api/v1/dormitories",
            get(crate::modules::academic_structure::transport::list_dormitories),
        )
        .route(
            "/api/v1/dormitories",
            axum::routing::post(crate::modules::academic_structure::transport::create_dormitory),
        )
        .route(
            "/api/v1/dormitories/{id}",
            get(crate::modules::academic_structure::transport::dormitory_detail),
        )
        .route(
            "/api/v1/dormitories/{id}",
            axum::routing::patch(crate::modules::academic_structure::transport::update_dormitory),
        )
        .route(
            "/api/v1/enrollments/transfer",
            axum::routing::post(crate::modules::academic_structure::transport::transfer_students),
        )
        .route(
            "/api/v1/enrollments/promote",
            axum::routing::post(crate::modules::academic_structure::transport::promote_students),
        )
        .route(
            "/api/v1/dormitories/{id}/structure",
            get(crate::modules::academic_structure::transport::dormitory_structure),
        )
        .route(
            "/api/v1/dormitories/{id}/available-tracks",
            get(crate::modules::academic_structure::transport::available_tracks),
        )
        .route(
            "/api/v1/tracks/{id}",
            axum::routing::patch(crate::modules::academic_structure::transport::update_track),
        )
        .route(
            "/api/v1/subjects/{id}",
            axum::routing::patch(crate::modules::academic_structure::transport::update_subject),
        )
        .route(
            "/api/v1/dormitories/{id}/tracks",
            axum::routing::post(crate::modules::academic_structure::transport::create_track),
        )
        .route(
            "/api/v1/dormitories/{id}/classes",
            axum::routing::post(crate::modules::academic_structure::transport::create_class),
        )
        .route(
            "/api/v1/tracks/{id}/subjects",
            axum::routing::post(crate::modules::academic_structure::transport::create_subject),
        )
        .route(
            "/api/v1/classes/{id}",
            axum::routing::patch(crate::modules::academic_structure::transport::update_class),
        )
        .route(
            "/api/v1/tracks/{id}/sks",
            axum::routing::post(crate::modules::academic_structure::transport::create_sks),
        )
        .route(
            "/api/v1/dormitories/{id}/tracks/{trackId}",
            axum::routing::post(crate::modules::academic_structure::transport::attach_track),
        )
        .route(
            "/api/v1/dormitories/{id}/tracks/{trackId}",
            axum::routing::delete(crate::modules::academic_structure::transport::detach_track),
        )
        .route(
            "/api/v1/sks/{id}",
            axum::routing::delete(crate::modules::academic_structure::transport::archive_sks),
        )
        .route(
            "/api/v1/sks/{id}/versions",
            axum::routing::post(crate::modules::academic_structure::transport::version_sks),
        )
        .route(
            "/api/v1/dormitories/{id}/tracks/{trackId}",
            axum::routing::patch(crate::modules::academic_structure::transport::reorder_track),
        )
        .route(
            "/api/v1/sks/reconciliation",
            get(crate::modules::academic_structure::transport::sks_reconciliation),
        )
        .route(
            "/api/v1/enrollments/move-dormitory",
            axum::routing::post(crate::modules::academic_structure::transport::move_dormitory),
        )
        .route("/health/live", get(transport::live))
        .route("/health/ready", get(transport::ready))
        .route("/internal/metrics", get(transport::metrics))
        .route(
            "/api/v1/auth/login",
            axum::routing::post(crate::modules::identity::transport::login),
        )
        .route(
            "/api/v1/auth/me",
            get(crate::modules::identity::transport::me),
        )
        .route(
            "/api/v1/auth/logout",
            axum::routing::post(crate::modules::identity::transport::logout),
        )
        .route(
            "/api/v1/auth/change-password",
            axum::routing::post(crate::modules::identity::transport::change_password),
        )
        .route(
            "/api/v1/audit-events",
            get(crate::modules::audit::transport::list),
        )
        .route(
            "/api/v1/audit-events/{id}",
            get(crate::modules::audit::transport::detail),
        )
        .route(
            "/api/v1/external-members/search",
            axum::routing::post(crate::modules::student::transport::search_members),
        )
        .route(
            "/api/v1/students",
            get(crate::modules::student::transport::list),
        )
        .route(
            "/api/v1/students",
            axum::routing::post(crate::modules::student::transport::create_student),
        )
        .route(
            "/api/v1/student-placement-options",
            get(crate::modules::student::transport::placement_options),
        )
        .route(
            "/api/v1/students/{id}/refresh-identity",
            axum::routing::post(crate::modules::student::transport::refresh_identity),
        )
        .route(
            "/api/v1/students/{id}/external-member",
            axum::routing::patch(crate::modules::student::transport::update_external_member),
        )
        .route(
            "/api/v1/students/{id}/reactivate",
            axum::routing::post(crate::modules::student::transport::reactivate_student),
        )
        .route(
            "/api/v1/students/{id}/placement",
            axum::routing::post(crate::modules::student::transport::assign_student),
        )
        .route(
            "/api/v1/students/{id}/exit",
            axum::routing::post(crate::modules::student::transport::exit_student),
        )
        .route(
            "/api/v1/students/{id}/history",
            get(crate::modules::student::transport::history),
        )
        .route(
            "/api/v1/students/{id}",
            get(crate::modules::student::transport::detail),
        )
        .route(
            "/api/v1/users/{id}/reset-password",
            axum::routing::post(crate::modules::identity::admin::transport::reset_password),
        )
        .route(
            "/api/v1/users",
            get(crate::modules::identity::admin::transport::list_users),
        )
        .route(
            "/api/v1/users/{id}",
            get(crate::modules::identity::admin::transport::user_detail),
        )
        .route(
            "/api/v1/users/{id}",
            axum::routing::patch(crate::modules::identity::admin::transport::update_user),
        )
        .route(
            "/api/v1/users",
            axum::routing::post(crate::modules::identity::admin::transport::create_user),
        )
        .route(
            "/api/v1/users/{id}/access",
            axum::routing::put(crate::modules::identity::admin::transport::set_access),
        )
        .route(
            "/api/v1/admin/catalog/{kind}",
            get(crate::modules::identity::admin::transport::catalog),
        )
        .route(
            "/api/v1/roles",
            axum::routing::post(crate::modules::identity::admin::transport::create_role),
        )
        .route(
            "/api/v1/roles/{id}",
            axum::routing::put(crate::modules::identity::admin::transport::update_role),
        )
        .route(
            "/api/v1/roles/{id}",
            axum::routing::delete(crate::modules::identity::admin::transport::delete_role),
        )
        .route(
            "/api/v1/roles/{id}",
            get(crate::modules::identity::admin::transport::role_detail),
        )
        .route(
            "/api/v1/access/me",
            get(crate::modules::access::transport::me),
        )
        .fallback(transport::not_found)
        .method_not_allowed_fallback(transport::method_not_allowed)
        .layer(middleware::from_fn_with_state(
            state.clone(),
            request_context,
        ))
        .with_state(state)
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::http::StatusCode;
    use axum::{body::Body, http::Request};
    use http_body_util::BodyExt;
    use serde_json::Value;
    use tower::ServiceExt;
    use uuid::Uuid;

    fn app_with_token(token: Option<&str>) -> Router {
        let pool = sqlx::postgres::PgPoolOptions::new()
            .acquire_timeout(std::time::Duration::from_millis(50))
            .connect_lazy("postgres://test:test@127.0.0.1:1/test")
            .expect("synthetic URL");
        router(AppState {
            attendance_repository: crate::modules::attendance::PgRepository { pool: pool.clone() },
            teaching_repository: crate::modules::teaching::PgRepository { pool: pool.clone() },
            admin_repository: crate::modules::identity::admin::PgRepository { pool: pool.clone() },
            own_access_repository: crate::modules::access::PgOwnAccess { pool: pool.clone() },
            academic_structure_repository: crate::modules::academic_structure::PgRepository {
                pool: pool.clone(),
            },
            student_repository: crate::modules::student::PgRepository { pool: pool.clone() },
            pool,
            environment: Arc::from("test"),
            metrics: Arc::default(),
            metrics_token: token.map(Arc::from),
            web_origin: None,
            member_source: None,
        })
    }

    fn app() -> Router {
        app_with_token(None)
    }

    #[tokio::test]
    async fn metrics_require_token_and_never_include_request_identifiers() {
        let token = "synthetic_token_12345678901234567890";
        let app = app_with_token(Some(token));
        let rejected = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/internal/metrics")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(rejected.status(), StatusCode::UNAUTHORIZED);
        assert_eq!(rejected.headers()["www-authenticate"], "Bearer");
        let valid = app
            .oneshot(
                Request::builder()
                    .uri("/internal/metrics?token=do-not-record")
                    .header("authorization", format!("Bearer {token}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(valid.status(), StatusCode::OK);
        let body = valid.into_body().collect().await.unwrap().to_bytes();
        let text = std::str::from_utf8(&body).unwrap();
        assert!(text.contains("http_server_requests_total 1\n"));
        assert!(text.contains("http_server_request_duration_seconds_count 1\n"));
        assert!(!text.contains("do-not-record") && !text.contains(token));
        let disabled = app_with_token(None)
            .oneshot(
                Request::builder()
                    .uri("/internal/metrics")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(disabled.status(), StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn live_has_matching_request_id() {
        let response = app()
            .oneshot(
                Request::builder()
                    .uri("/health/live")
                    .header("x-request-id", "00000000-0000-4000-8000-000000000001")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(
            response.headers()["x-request-id"],
            "00000000-0000-4000-8000-000000000001"
        );
        let bytes = response.into_body().collect().await.unwrap().to_bytes();
        let json: Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(
            json["meta"]["requestId"],
            "00000000-0000-4000-8000-000000000001"
        );
    }

    #[tokio::test]
    async fn readiness_failure_is_safe_and_bounded() {
        let response = tokio::time::timeout(
            std::time::Duration::from_secs(3),
            app().oneshot(
                Request::builder()
                    .uri("/health/ready")
                    .body(Body::empty())
                    .unwrap(),
            ),
        )
        .await
        .unwrap()
        .unwrap();
        assert_eq!(response.status(), StatusCode::SERVICE_UNAVAILABLE);
        let bytes = response.into_body().collect().await.unwrap().to_bytes();
        let body = String::from_utf8(bytes.to_vec()).unwrap();
        assert!(body.contains("SERVICE_UNAVAILABLE"));
        assert!(!body.contains("postgres://"));
    }

    #[tokio::test]
    async fn unknown_route_is_safe() {
        let response = app()
            .oneshot(
                Request::builder()
                    .uri("/unknown")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::NOT_FOUND);
        assert!(response.headers().contains_key("x-request-id"));
    }

    #[tokio::test]
    async fn untrusted_request_id_is_replaced() {
        let response = app()
            .oneshot(
                Request::builder()
                    .uri("/health/live")
                    .header("x-request-id", "untrusted-user-value")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        let id = response.headers()["x-request-id"].to_str().unwrap();
        assert!(Uuid::parse_str(id).is_ok());
        assert_ne!(id, "untrusted-user-value");
    }

    #[tokio::test]
    async fn unsupported_method_has_allow_header() {
        let response = app()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/health/live")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::METHOD_NOT_ALLOWED);
        assert_eq!(response.headers()["allow"], "GET, HEAD");
    }

    #[tokio::test]
    async fn login_only_allows_post() {
        let response = app()
            .oneshot(
                Request::builder()
                    .uri("/api/v1/auth/login")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::METHOD_NOT_ALLOWED);
        assert_eq!(response.headers()["allow"], "POST");
    }
}

mod app;
mod config;
mod modules;
mod shared;

use std::{future::IntoFuture, sync::Arc, time::Duration};

use app::AppState;
use config::Config;
use shared::observability::service_event;

#[tokio::main]
async fn main() {
    let mut args = std::env::args().skip(1);
    let command = args.next();
    if args.next().is_some() || !matches!(command.as_deref(), None | Some("migrate")) {
        eprintln!("Usage: sigap-backend [migrate]");
        std::process::exit(2);
    }
    let config = match Config::from_env() {
        Ok(config) => config,
        Err(message) => {
            service_event("ERROR", "unknown", "startup.configuration.invalid", message);
            std::process::exit(1);
        }
    };
    if command.as_deref() == Some("migrate") {
        let result = sqlx::migrate!("./migrations").run(&config.pool).await;
        config.pool.close().await;
        if result.is_err() {
            service_event(
                "ERROR",
                &config.environment,
                "migration.failed",
                "Migration failed",
            );
            std::process::exit(1);
        }
        service_event(
            "INFO",
            &config.environment,
            "migration.completed",
            "Migration completed",
        );
        return;
    }
    let listener = match tokio::net::TcpListener::bind(config.address).await {
        Ok(listener) => listener,
        Err(_) => {
            service_event(
                "ERROR",
                &config.environment,
                "startup.bind.failed",
                "Unable to bind listener",
            );
            std::process::exit(1);
        }
    };
    let pool = config.pool.clone();
    let app = app::router(AppState {
        attendance_repository: modules::attendance::PgRepository {
            pool: config.pool.clone(),
        },
        teaching_repository: modules::teaching::PgRepository {
            pool: config.pool.clone(),
        },
        academic_structure_repository: modules::academic_structure::PgRepository {
            pool: config.pool.clone(),
        },
        student_repository: modules::student::PgRepository {
            pool: config.pool.clone(),
        },
        admin_repository: modules::identity::admin::PgRepository {
            pool: config.pool.clone(),
        },
        own_access_repository: modules::access::PgOwnAccess {
            pool: config.pool.clone(),
        },
        pool: config.pool,
        environment: Arc::from(config.environment.as_str()),
        metrics: Arc::default(),
        metrics_token: config.metrics_token.map(Arc::from),
        web_origin: config.web_origin.map(Arc::from),
        member_source: config.member_source,
    });
    service_event(
        "INFO",
        &config.environment,
        "service.started",
        "Service started",
    );
    let (shutdown_tx, shutdown_rx) = tokio::sync::oneshot::channel::<()>();
    let server = axum::serve(listener, app)
        .with_graceful_shutdown(async {
            let _ = shutdown_rx.await;
        })
        .into_future();
    tokio::pin!(server);
    let result = tokio::select! {
        result = &mut server => result,
        _ = shutdown_signal() => {
            let _ = shutdown_tx.send(());
            match tokio::time::timeout(Duration::from_secs(10), &mut server).await {
                Ok(result) => result,
                Err(_) => {
                    service_event("ERROR", &config.environment, "service.shutdown.timeout", "Shutdown timed out");
                    std::process::exit(1);
                }
            }
        }
    };
    let _ = tokio::time::timeout(Duration::from_secs(2), pool.close()).await;
    if result.is_err() {
        service_event(
            "ERROR",
            &config.environment,
            "service.failed",
            "Service failed",
        );
        std::process::exit(1);
    }
    service_event(
        "INFO",
        &config.environment,
        "service.stopped",
        "Service stopped",
    );
}

async fn shutdown_signal() {
    #[cfg(unix)]
    {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut terminate) => {
                tokio::select! {
                    _ = tokio::signal::ctrl_c() => {},
                    _ = terminate.recv() => {},
                }
            }
            Err(_) => {
                let _ = tokio::signal::ctrl_c().await;
            }
        }
    }
    #[cfg(not(unix))]
    {
        let _ = tokio::signal::ctrl_c().await;
    }
}

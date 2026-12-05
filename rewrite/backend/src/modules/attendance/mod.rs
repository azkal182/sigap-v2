//! Attendance use cases and transaction adapters.
mod application;
mod domain;
mod infrastructure;
pub(crate) mod transport;
pub(crate) use infrastructure::PgRepository;
mod shadow;

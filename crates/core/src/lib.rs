//! Núcleo da plataforma de estudos: autenticação Google, cliente Drive,
//! varredura/inspeção de formatos, cache em blocos e proxy de streaming local.

pub mod auth;
pub mod cache;
pub mod drive;
pub mod paths;
pub mod probe;
pub mod proxy;
pub mod range;
pub mod scan;
pub mod stats;
pub mod testkit;

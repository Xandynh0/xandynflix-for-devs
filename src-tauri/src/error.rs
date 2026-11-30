//! Erro serializável devolvido aos comandos. Nunca inclui tokens ou segredos:
//! as mensagens vêm do núcleo, que não os imprime.

use serde::Serialize;

#[derive(Debug, Serialize, Clone)]
pub struct CmdError {
    /// Código estável para a interface decidir o que mostrar.
    pub code: &'static str,
    pub message: String,
}

impl CmdError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self { code, message: message.into() }
    }
}

impl From<anyhow::Error> for CmdError {
    fn from(e: anyhow::Error) -> Self {
        Self::new("internal", format!("{e:#}"))
    }
}

impl From<estudos_store::StoreError> for CmdError {
    fn from(e: estudos_store::StoreError) -> Self {
        match e {
            estudos_store::StoreError::Invalid(m) => Self::new("invalid", m),
            other => Self::new("database", other.to_string()),
        }
    }
}

impl From<std::io::Error> for CmdError {
    fn from(e: std::io::Error) -> Self {
        Self::new("io", e.to_string())
    }
}

pub type CmdResult<T> = Result<T, CmdError>;

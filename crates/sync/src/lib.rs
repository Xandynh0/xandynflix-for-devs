//! Sincronização **somente leitura** de uma pasta do Google Drive para o catálogo SQLite.
//!
//! Consistência:
//! - **Completa**: guarda o marcador da API de mudanças ANTES de varrer (T0), varre a
//!   árvore para a memória, depois aplica todas as mudanças ocorridas desde T0 (o que
//!   mudou *durante* a varredura) e obtém T1. Só então confirma catálogo + T1 numa
//!   única transação.
//! - **Incremental**: parte do catálogo confirmado + marcador salvo, lê todas as páginas
//!   de mudanças, aplica em memória e confirma do mesmo jeito.
//! - Erro ou cancelamento em qualquer ponto antes da confirmação: nada é gravado além do
//!   registro da execução (failed/cancelled). Catálogo e marcador anteriores permanecem.
//!
//! Nenhuma chamada de escrita existe aqui; além disso o escopo OAuth é `drive.readonly`.

mod apply;
mod convert;
mod engine;
mod progress;

pub use engine::{Mode, RunOutcome, SyncError, Syncer};
pub use progress::{Phase, Progress};

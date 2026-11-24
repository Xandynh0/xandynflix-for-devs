use serde::Serialize;
use std::time::Instant;
use tokio::sync::watch;

#[derive(Debug, Clone, Copy, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Phase {
    #[default]
    Starting,
    /// Varrendo a árvore de pastas (sincronização completa).
    Scanning,
    /// Lendo mudanças da API (incremental, ou o que mudou durante a varredura).
    FetchingChanges,
    /// Varrendo pastas que entraram na biblioteca.
    ScanningNewFolders,
    /// Gravando o catálogo (transação única).
    Committing,
}

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub run_id: i64,
    pub mode: String,
    pub phase: Phase,
    pub folders_scanned: u64,
    pub items_found: u64,
    pub videos_found: u64,
    pub bytes_found: u64,
    pub changes_seen: u64,
    pub requests: u64,
    pub elapsed_ms: u64,
}

pub(crate) struct Reporter {
    tx: watch::Sender<Progress>,
    started: Instant,
    req0: u64,
}

impl Reporter {
    pub fn new(tx: watch::Sender<Progress>, run_id: i64, mode: &str, req0: u64) -> Self {
        tx.send_replace(Progress { run_id, mode: mode.into(), ..Default::default() });
        Self { tx, started: Instant::now(), req0 }
    }

    pub fn update(&self, requests_now: u64, f: impl FnOnce(&mut Progress)) {
        let elapsed = self.started.elapsed().as_millis() as u64;
        let req = requests_now.saturating_sub(self.req0);
        self.tx.send_modify(|p| {
            f(p);
            p.elapsed_ms = elapsed;
            p.requests = req;
        });
    }

    pub fn requests(&self, requests_now: u64) -> u64 {
        requests_now.saturating_sub(self.req0)
    }
}

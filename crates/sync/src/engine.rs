use crate::apply::apply_changes;
use crate::convert::to_item;
use crate::progress::{Phase, Progress, Reporter};
use estudos_core::drive::{Change, DriveApiError, DriveClient, DriveFile};
use estudos_store::{CatalogItem, CommitRequest, CommitStats, Root, Store, StoreError, Totals};
use futures_util::stream::{self, StreamExt};
use std::collections::{HashMap, HashSet};
use std::future::Future;
use std::sync::Arc;
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

const PARENTS_PER_QUERY: usize = 25;
const PARALLEL_QUERIES: usize = 4;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Full,
    Incremental,
}

impl Mode {
    pub fn as_str(self) -> &'static str {
        match self {
            Mode::Full => "full",
            Mode::Incremental => "incremental",
        }
    }
}

#[derive(Debug, thiserror::Error)]
pub enum SyncError {
    #[error("Sincronização cancelada.")]
    Cancelled,
    #[error("A pasta da biblioteca não está acessível: {0}.")]
    RootUnavailable(String),
    #[error("A autorização do Google expirou ou foi revogada. Conecte novamente.")]
    SignedOut,
    #[error("Falha ao acessar o Google Drive: {0}")]
    Drive(String),
    #[error("Falha no banco de dados: {0}")]
    Store(#[from] StoreError),
}

impl SyncError {
    pub fn code(&self) -> &'static str {
        match self {
            SyncError::Cancelled => "cancelled",
            SyncError::RootUnavailable(_) => "root_unavailable",
            SyncError::SignedOut => "signed_out",
            SyncError::Drive(_) => "drive",
            SyncError::Store(_) => "database",
        }
    }

    fn from_drive(e: anyhow::Error) -> Self {
        let msg = format!("{e:#}");
        if msg.contains("faça login novamente") || msg.contains("invalid_grant") || msg.contains("nenhuma conta conectada") {
            SyncError::SignedOut
        } else {
            SyncError::Drive(msg)
        }
    }
}

#[derive(Debug, Clone)]
pub struct RunOutcome {
    pub run_id: i64,
    pub effective_mode: Mode,
    pub stats: CommitStats,
    pub totals: Totals,
    pub changes_seen: i64,
    pub requests: i64,
    pub note: Option<String>,
}

/// Resultado de uma execução antes da confirmação.
struct Prepared {
    mode: Mode,
    desired: HashMap<String, CatalogItem>,
    token: String,
    changes_seen: i64,
    note: Option<String>,
    root_name: String,
}

enum ChangesError {
    InvalidToken(String),
    Other(SyncError),
}

#[derive(Clone)]
pub struct Syncer {
    drive: DriveClient,
    store: Arc<Store>,
}

impl Syncer {
    pub fn new(drive: DriveClient, store: Arc<Store>) -> Self {
        Self { drive, store }
    }

    /// Executa uma sincronização da raiz. Em qualquer erro/cancelamento, o catálogo e o
    /// marcador permanecem como estavam; a execução fica registrada como failed/cancelled.
    pub async fn run(
        &self,
        root: &Root,
        mode: Mode,
        cancel: CancellationToken,
        progress: watch::Sender<Progress>,
    ) -> Result<RunOutcome, SyncError> {
        let run_id = self.store.begin_run(root.id, mode.as_str())?;
        let rep = Reporter::new(progress, run_id, mode.as_str(), self.drive.request_count());
        let prepared = self.prepare(root, mode, &cancel, &rep).await;

        // Último ponto em que o cancelamento é aceito: a confirmação é atômica.
        let prepared = match prepared {
            Ok(p) if cancel.is_cancelled() => Err((SyncError::Cancelled, Some(p.mode))),
            other => other.map_err(|e| (e, None)),
        };
        let requests = rep.requests(self.drive.request_count()) as i64;
        match prepared {
            Ok(p) => {
                rep.update(self.drive.request_count(), |pr| pr.phase = Phase::Committing);
                let req = CommitRequest {
                    root_id: root.id,
                    run_id,
                    effective_mode: p.mode.as_str(),
                    new_token: &p.token,
                    changes_seen: p.changes_seen,
                    requests,
                    note: p.note.as_deref(),
                    root_name: &p.root_name,
                };
                match self.store.commit_sync(&req, &p.desired) {
                    Ok(stats) => Ok(RunOutcome {
                        run_id,
                        effective_mode: p.mode,
                        stats,
                        totals: self.store.totals(root.id)?,
                        changes_seen: p.changes_seen,
                        requests,
                        note: p.note,
                    }),
                    Err(e) => {
                        let err = SyncError::Store(e);
                        self.store.finish_run_unsuccessful(run_id, "failed", Some(p.mode.as_str()), Some(err.code()), Some(&err.to_string()), requests)?;
                        Err(err)
                    }
                }
            }
            Err((err, eff)) => {
                if matches!(err, SyncError::RootUnavailable(_)) {
                    self.store.set_root_available(root.id, false)?;
                }
                let status = if matches!(err, SyncError::Cancelled) { "cancelled" } else { "failed" };
                self.store.finish_run_unsuccessful(
                    run_id,
                    status,
                    eff.map(Mode::as_str),
                    Some(err.code()),
                    Some(&err.to_string()),
                    requests,
                )?;
                Err(err)
            }
        }
    }

    async fn prepare(&self, root: &Root, mode: Mode, cancel: &CancellationToken, rep: &Reporter) -> Result<Prepared, SyncError> {
        if mode == Mode::Incremental {
            let state = self.store.sync_state(root.id)?;
            let current = self.store.load_items(root.id)?;
            match (state.changes_token, current.is_empty()) {
                (Some(token), false) => match self.incremental(root, token, current, cancel, rep).await {
                    Ok(p) => return Ok(p),
                    Err(ChangesError::Other(e)) => return Err(e),
                    Err(ChangesError::InvalidToken(why)) => {
                        tracing::warn!("marcador de mudanças inválido ({why}); fazendo sincronização completa");
                        let mut p = self.full(root, cancel, rep).await?;
                        p.note = Some("Marcador de mudanças recusado pelo Drive; feita sincronização completa.".into());
                        return Ok(p);
                    }
                },
                _ => {
                    let mut p = self.full(root, cancel, rep).await?;
                    p.note = Some("Sem sincronização anterior válida; feita sincronização completa.".into());
                    return Ok(p);
                }
            }
        }
        self.full(root, cancel, rep).await
    }

    // ---------------- Completa ----------------

    async fn full(&self, root: &Root, cancel: &CancellationToken, rep: &Reporter) -> Result<Prepared, SyncError> {
        rep.update(self.drive.request_count(), |p| {
            p.mode = "full".into();
            p.phase = Phase::Scanning;
        });
        // T0 ANTES de varrer: tudo que mudar a partir daqui será reaplicado no fim.
        let t0 = self.guard(cancel, self.drive.start_page_token()).await?;
        let root_file = self.root_file(root, cancel).await?;
        let mut map = HashMap::new();
        map.insert(root_file.id.clone(), to_item(&root_file, None));
        self.scan(&mut map, vec![root_file.id.clone()], cancel, rep, Phase::Scanning).await?;

        // Mudanças ocorridas durante a varredura.
        rep.update(self.drive.request_count(), |p| p.phase = Phase::FetchingChanges);
        let (changes, t1) = match self.fetch_changes(&t0, cancel, rep).await {
            Ok(x) => x,
            Err(ChangesError::Other(e)) => return Err(e),
            Err(ChangesError::InvalidToken(why)) => return Err(SyncError::Drive(format!("marcador recém-obtido recusado: {why}"))),
        };
        let changes_seen = changes.len() as i64;
        let to_scan = apply_changes(&mut map, &root.drive_id, changes)?;
        if !to_scan.is_empty() {
            self.scan(&mut map, to_scan, cancel, rep, Phase::ScanningNewFolders).await?;
        }
        let root_name = map.get(&root.drive_id).map(|r| r.name.clone()).unwrap_or_else(|| root.name.clone());
        Ok(Prepared { mode: Mode::Full, desired: map, token: t1, changes_seen, note: None, root_name })
    }

    async fn root_file(&self, root: &Root, cancel: &CancellationToken) -> Result<DriveFile, SyncError> {
        let res = tokio::select! {
            biased;
            _ = cancel.cancelled() => return Err(SyncError::Cancelled),
            r = self.drive.get_file(&root.drive_id) => r,
        };
        match res {
            Ok(f) if !f.is_folder() => Err(SyncError::RootUnavailable("o item selecionado não é uma pasta".into())),
            Ok(f) if f.trashed => Err(SyncError::RootUnavailable("a pasta está na lixeira".into())),
            Ok(f) => Ok(f),
            Err(e) => match e.downcast_ref::<DriveApiError>() {
                Some(d) if d.status == 404 => Err(SyncError::RootUnavailable("a pasta não foi encontrada".into())),
                _ => Err(SyncError::from_drive(e)),
            },
        }
    }

    // ---------------- Incremental ----------------

    async fn incremental(
        &self,
        root: &Root,
        token: String,
        mut map: HashMap<String, CatalogItem>,
        cancel: &CancellationToken,
        rep: &Reporter,
    ) -> Result<Prepared, ChangesError> {
        rep.update(self.drive.request_count(), |p| {
            p.mode = "incremental".into();
            p.phase = Phase::FetchingChanges;
            p.items_found = map.len() as u64;
        });
        let (changes, t1) = self.fetch_changes(&token, cancel, rep).await?;
        let changes_seen = changes.len() as i64;
        let to_scan = apply_changes(&mut map, &root.drive_id, changes).map_err(ChangesError::Other)?;
        if !to_scan.is_empty() {
            self.scan(&mut map, to_scan, cancel, rep, Phase::ScanningNewFolders).await.map_err(ChangesError::Other)?;
        }
        let root_name = map.get(&root.drive_id).map(|r| r.name.clone()).unwrap_or_else(|| root.name.clone());
        Ok(Prepared { mode: Mode::Incremental, desired: map, token: t1, changes_seen, note: None, root_name })
    }

    /// Lê todas as páginas a partir de `token`. Só devolve o novo marcador se chegou à
    /// última página (onde a API informa `newStartPageToken`).
    async fn fetch_changes(&self, token: &str, cancel: &CancellationToken, rep: &Reporter) -> Result<(Vec<Change>, String), ChangesError> {
        let mut all = Vec::new();
        let mut page = token.to_string();
        let mut first = true;
        loop {
            let res = tokio::select! {
                biased;
                _ = cancel.cancelled() => return Err(ChangesError::Other(SyncError::Cancelled)),
                r = self.drive.list_changes(&page) => r,
            };
            let p = match res {
                Ok(p) => p,
                Err(e) => {
                    let invalid = e.downcast_ref::<DriveApiError>().is_some_and(|d| matches!(d.status, 400 | 404 | 410));
                    return Err(if first && invalid {
                        ChangesError::InvalidToken(format!("{e:#}"))
                    } else {
                        ChangesError::Other(SyncError::from_drive(e))
                    });
                }
            };
            first = false;
            all.extend(p.changes);
            rep.update(self.drive.request_count(), |pr| pr.changes_seen = all.len() as u64);
            match (p.next_page_token, p.new_start_page_token) {
                (Some(next), _) => page = next,
                (None, Some(new_start)) => return Ok((all, new_start)),
                (None, None) => {
                    return Err(ChangesError::Other(SyncError::Drive(
                        "resposta da API de mudanças sem próximo marcador".into(),
                    )))
                }
            }
        }
    }

    // ---------------- Varredura ----------------

    /// Varre (em largura) as subárvores das pastas indicadas, inserindo no `map`.
    async fn scan(
        &self,
        map: &mut HashMap<String, CatalogItem>,
        start: Vec<String>,
        cancel: &CancellationToken,
        rep: &Reporter,
        phase: Phase,
    ) -> Result<(), SyncError> {
        let mut visited: HashSet<String> = HashSet::new();
        let mut frontier: Vec<String> = start.into_iter().filter(|id| visited.insert(id.clone())).collect();
        let mut folders_scanned = 0u64;
        // Contadores incrementais (o mapa pode ter centenas de milhares de itens).
        let (mut items, mut videos, mut bytes) = map.values().fold((0u64, 0u64, 0u64), |a, it| {
            (a.0 + 1, a.1 + (it.kind == "video") as u64, a.2 + if it.kind == "folder" { 0 } else { it.size.unwrap_or(0) as u64 })
        });
        while !frontier.is_empty() {
            let batches: Vec<Vec<String>> = frontier.chunks(PARENTS_PER_QUERY).map(|c| c.to_vec()).collect();
            frontier.clear();
            let drive = &self.drive;
            let mut results = stream::iter(batches)
                .map(|batch| async move { drive.list_children(&batch).await.map(|files| (batch, files)) })
                .buffer_unordered(PARALLEL_QUERIES);
            loop {
                let next = tokio::select! {
                    biased;
                    _ = cancel.cancelled() => return Err(SyncError::Cancelled),
                    n = results.next() => n,
                };
                let Some(res) = next else { break };
                let (batch, files) = res.map_err(SyncError::from_drive)?;
                folders_scanned += batch.len() as u64;
                let batch: HashSet<String> = batch.into_iter().collect();
                for f in files {
                    let Some(parent) = f.parents.iter().find(|p| batch.contains(*p)).cloned() else { continue };
                    if f.is_folder() && visited.insert(f.id.clone()) {
                        frontier.push(f.id.clone());
                    }
                    // Atalhos são registrados mas não seguidos nesta etapa.
                    let item = to_item(&f, Some(&parent));
                    let weight = |it: &CatalogItem| (1u64, (it.kind == "video") as u64, if it.kind == "folder" { 0 } else { it.size.unwrap_or(0) as u64 });
                    let (ni, nv, nb) = weight(&item);
                    if let Some(old) = map.insert(f.id.clone(), item) {
                        let (oi, ov, ob) = weight(&old);
                        items -= oi;
                        videos -= ov;
                        bytes -= ob;
                    }
                    items += ni;
                    videos += nv;
                    bytes += nb;
                }
                rep.update(drive.request_count(), |p| {
                    p.phase = phase;
                    p.folders_scanned = p.folders_scanned.max(folders_scanned);
                    p.items_found = items;
                    p.videos_found = videos;
                    p.bytes_found = bytes;
                });
            }
        }
        Ok(())
    }

    async fn guard<T>(&self, cancel: &CancellationToken, fut: impl Future<Output = anyhow::Result<T>>) -> Result<T, SyncError> {
        tokio::select! {
            biased;
            _ = cancel.cancelled() => Err(SyncError::Cancelled),
            r = fut => r.map_err(SyncError::from_drive),
        }
    }
}
